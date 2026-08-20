// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { routeAgentRequest } from "agents";
import { Hono, type Context } from "hono";
import { jwtVerify, createRemoteJWKSet } from "jose";
import { createRequestHandler } from "react-router";
import { app as apiApp, receiveEmail } from "./index";
import { EmailMCP } from "./mcp";
import type { Env } from "./types";
import { getAuthenticatedEmail } from "./lib/auth";
import { getMember } from "./lib/mailboxMembers";

export { MailboxDO } from "./durableObject";
export { EmailAgent } from "./agent";
export { EmailMCP } from "./mcp";

declare module "react-router" {
	export interface AppLoadContext {
		cloudflare: {
			env: Env;
			ctx: ExecutionContext;
		};
	}
}

const requestHandler = createRequestHandler(
	() => import("virtual:react-router/server-build"),
	import.meta.env.MODE,
);

function getAccessUrls(teamDomain: string) {
	const certsPath = "/cdn-cgi/access/certs";
	const teamUrl = new URL(teamDomain);
	const issuer = teamUrl.origin;
	const certsUrl = teamUrl.pathname.endsWith(certsPath)
		? teamUrl
		: new URL(certsPath, issuer);

	return { issuer, certsUrl };
}

// Main app that wraps the API and adds React Router fallback
const app = new Hono<{ Bindings: Env }>();

// Cloudflare Access JWT validation middleware (production only)
app.use("*", async (c, next) => {
	// Skip validation in development
	if (import.meta.env.DEV) {
		return next();
	}

	const { POLICY_AUD, TEAM_DOMAIN } = c.env;

	// Fail closed in production if Access is not configured.
	if (!POLICY_AUD || !TEAM_DOMAIN) {
		return c.text(
			"Cloudflare Access must be configured in production. Set POLICY_AUD and TEAM_DOMAIN.",
			500,
		);
	}

	const token = c.req.header("cf-access-jwt-assertion");
	if (!token) {
		return c.text("Missing required CF Access JWT", 403);
	}

	try {
		const { issuer, certsUrl } = getAccessUrls(TEAM_DOMAIN);
		const JWKS = createRemoteJWKSet(certsUrl);
		await jwtVerify(token, JWKS, {
			issuer,
			audience: POLICY_AUD,
		});
	} catch {
		return c.text("Invalid or expired Access token", 403);
	}

	// Passing Access only establishes identity (see the
	// Cf-Access-Authenticated-User-Email header it sets on the way through).
	// It is not by itself authorization for any particular mailbox -- that's
	// enforced per-mailbox further down the request pipeline (requireMailbox
	// in workers/lib/mailbox.ts, and the /agents/* and /mcp handling below).
	return next();
});

// MCP server endpoint — used by AI coding tools (ProtoAgent, Claude Code, Cursor, etc.)
// Must be before API routes and React Router catch-all
const mcpHandler = EmailMCP.serve("/mcp", { binding: "EMAIL_MCP" });

/**
 * MCP tool calls carry `mailboxId` as a JSON-RPC argument, not as part of
 * the URL, so there's no path segment to gate here the way the REST API and
 * /agents/* routes are gated below. Instead we thread the caller's
 * authenticated email through to the EmailMCP Durable Object via
 * `ExecutionContext.props` -- the same extension point the Agents SDK uses
 * for OAuth-based auth -- and EmailMCP checks per-mailbox membership inside
 * each tool call (see workers/mcp/index.ts). `getAgentByName` re-sends
 * `ctx.props` to the Durable Object on every request, so this stays correct
 * across a whole MCP session, not just at connection time.
 */
function withMcpAuthProps(c: Context<{ Bindings: Env }>) {
	const email = getAuthenticatedEmail(c);
	const ctx = c.executionCtx as ExecutionContext & { props?: Record<string, unknown> };
	ctx.props = { authEmail: email };
	return mcpHandler.fetch(c.req.raw, c.env, ctx);
}
app.all("/mcp", async (c) => withMcpAuthProps(c));
app.all("/mcp/*", async (c) => withMcpAuthProps(c));

// Mount the API routes
app.route("/", apiApp);

// Agent WebSocket routing - must be before React Router catch-all
app.all("/agents/*", async (c) => {
	// Agent URLs are /agents/:namespace/:mailboxId/... (partyserver's routing
	// convention -- :namespace is the kebab-cased DO binding, e.g.
	// "email-agent", and :mailboxId is the per-mailbox agent instance name,
	// see useAgent({ agent: "EmailAgent", name: mailboxId }) on the frontend).
	// Gate on membership before handing off to routeAgentRequest so a
	// teammate who passes Access but isn't on this mailbox can't open its
	// agent chat or drive its email tools over the WebSocket.
	const parts = new URL(c.req.url).pathname.split("/").filter(Boolean);
	const rawMailboxId = parts[2];
	if (!rawMailboxId) return c.text("Mailbox ID required", 400);
	const mailboxId = decodeURIComponent(rawMailboxId);

	const email = getAuthenticatedEmail(c);
	if (!email) return c.text("Missing authenticated user identity", 403);
	const member = await getMember(c.env.BUCKET, mailboxId, email);
	if (!member) return c.text("You do not have access to this mailbox", 403);

	const response = await routeAgentRequest(c.req.raw, c.env);
	if (response) return response;
	return c.text("Agent not found", 404);
});

// React Router catch-all: serves the SPA for all non-API routes
app.all("*", (c) => {
	return requestHandler(c.req.raw, {
		cloudflare: { env: c.env, ctx: c.executionCtx as ExecutionContext },
	});
});

// Export the Hono app as the default export with an email handler
export default {
	fetch: app.fetch,
	async email(
		event: { raw: ReadableStream; rawSize: number },
		env: Env,
		ctx: ExecutionContext,
	) {
		try {
			await receiveEmail(event, env, ctx);
		} catch (e) {
			console.error("Failed to process incoming email:", (e as Error).message, (e as Error).stack);
			// Re-throw so Cloudflare's email routing can retry delivery or bounce the message.
			// Swallowing the error would silently drop the email.
			throw e;
		}
	},
};
