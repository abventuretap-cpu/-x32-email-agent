// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

/**
 * Identity extraction for the multi-tenant authorization layer.
 *
 * Cloudflare Access already validates the caller's JWT (see workers/app.ts)
 * and, once validated, forwards the authenticated user's email on every
 * request in the `Cf-Access-Authenticated-User-Email` header. That header is
 * the identity source for per-mailbox membership checks -- we don't run a
 * separate login system.
 */
import type { Env } from "../types";

const ACCESS_EMAIL_HEADER = "Cf-Access-Authenticated-User-Email";

/**
 * Structurally-typed subset of Hono's `Context` -- deliberately not
 * `Context<...>` itself. Hono's Variables generic makes Context invariant
 * enough that a `Context<MailboxContext>` (extra Variables) can't be passed
 * where a `Context<{ Bindings: Env }>` is expected, even though every
 * caller here only ever reads `req.header()` and `env`. This narrower type
 * is what actually gets used, so it's what every call site -- regardless of
 * which Variables its own Context carries -- can pass without a cast.
 */
interface RequestLike {
	req: { header: (name: string) => string | undefined };
	env: Env;
}

/**
 * Resolve the authenticated caller's email for the current request.
 *
 * In production this always comes from the Cloudflare Access header (Access
 * sits in front of the whole Worker, so the header is present on every
 * request once Access is configured -- see workers/app.ts's JWT middleware).
 *
 * In local development, Access is skipped entirely (no Cloudflare account
 * involved), so there is no header to read. `DEV_USER_EMAIL` lets you set a
 * stable local identity to develop and test the membership model against;
 * it defaults to `dev@localhost` if unset. This fallback only applies in
 * dev -- it is never consulted in production.
 */
export function getAuthenticatedEmail(c: RequestLike): string | null {
	const header = c.req.header(ACCESS_EMAIL_HEADER);
	if (header) return header.toLowerCase();
	if (import.meta.env.DEV) {
		return (c.env.DEV_USER_EMAIL || "dev@localhost").toLowerCase();
	}
	return null;
}
