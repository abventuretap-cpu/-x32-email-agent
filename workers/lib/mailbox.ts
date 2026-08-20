// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

/**
 * Hono middleware to handle repetitive Mailbox Durable Object instantiation
 * and per-mailbox authorization.
 *
 * Checks if the mailbox exists in R2, checks that the authenticated caller
 * is a member of it (see workers/lib/mailboxMembers.ts), then instantiates
 * the DO stub and attaches it -- along with the caller's email and role --
 * to the Hono context.
 */
import { createMiddleware } from "hono/factory";
import type { MailboxDO } from "../durableObject";
import type { Env } from "../types";
import { getAuthenticatedEmail } from "./auth";
import { getMember, type MailboxRole } from "./mailboxMembers";

export type MailboxContext = {
	Bindings: Env;
	Variables: {
		mailboxStub: DurableObjectStub<MailboxDO>;
		authEmail: string;
		mailboxRole: MailboxRole;
	};
};

export const requireMailbox = createMiddleware<MailboxContext>(async (c, next) => {
	const rawId = c.req.param("mailboxId");
	if (!rawId) return c.json({ error: "Mailbox ID required" }, 400);
	const mailboxId = decodeURIComponent(rawId);

	// Verify mailbox exists
	const key = `mailboxes/${mailboxId}.json`;
	const obj = await c.env.BUCKET.head(key);
	if (!obj) {
		return c.json({ error: "Not found" }, 404);
	}

	// Verify the caller is a member of this specific mailbox. Passing the
	// shared Cloudflare Access policy is not enough on its own -- that only
	// proves who the caller is, not which mailboxes they're allowed to touch.
	const email = getAuthenticatedEmail(c);
	if (!email) {
		return c.json({ error: "Missing authenticated user identity" }, 403);
	}
	const member = await getMember(c.env.BUCKET, mailboxId, email);
	if (!member) {
		return c.json({ error: "You do not have access to this mailbox" }, 403);
	}

	// Instantiate DO stub
	const ns = c.env.MAILBOX;
	const id = ns.idFromName(mailboxId);
	const stub = ns.get(id);

	c.set("mailboxStub", stub);
	c.set("authEmail", email);
	c.set("mailboxRole", member.role);

	await next();
});

/**
 * Hono middleware to restrict an already-authorized mailbox request to the
 * mailbox's owner. Must run after `requireMailbox`, which sets `mailboxRole`.
 */
export const requireOwner = createMiddleware<MailboxContext>(async (c, next) => {
	if (c.var.mailboxRole !== "owner") {
		return c.json({ error: "Only the mailbox owner can perform this action" }, 403);
	}
	await next();
});
