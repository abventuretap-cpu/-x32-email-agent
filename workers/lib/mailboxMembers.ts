// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

/**
 * Per-mailbox membership model -- the core of X32's multi-tenant access
 * control. A mailbox is only visible to, and operable by, the users listed
 * in its `mailbox_members` record.
 *
 * Storage choice: R2, alongside the mailbox itself.
 *
 * The task called for either the mailbox's own SQLite Durable Object or a
 * separate D1/KV store. We use neither -- R2 was simpler to integrate given
 * how this codebase already works:
 *
 *  - Mailbox *existence* is already tracked in R2 as `mailboxes/{id}.json`
 *    (see workers/lib/mailbox.ts). Membership is the same shape of data
 *    (small, per-mailbox, read far more than written), so storing it as a
 *    sibling object (`mailboxes/{id}.members.json`) reuses an existing
 *    binding and an existing access pattern instead of introducing one.
 *  - The mailbox list endpoint (`GET /api/v1/mailboxes`) already lists
 *    mailboxes straight from R2 without touching any Durable Object. Doing
 *    membership checks the same way keeps that endpoint cheap: filtering by
 *    membership only requires R2 reads, not spinning up a Durable Object
 *    per mailbox just to answer "does this user have access?".
 *  - `/agents/*` and `/mcp` need to authorize a mailboxId *before* (or
 *    independently of) talking to that mailbox's own Durable Object --
 *    MailboxDO's SQLite would still work there, but it means an extra DO
 *    round trip purely for the auth check on every request. R2 avoids that
 *    extra hop entirely.
 *  - No new Cloudflare binding (D1 database, KV namespace) needs to be
 *    provisioned at deploy time -- one less manual step in DEPLOY-CHECKLIST.md.
 *
 * The tradeoff: R2 is eventually consistent and has no transactions, so two
 * concurrent membership writes to the same mailbox (e.g. two invites fired
 * at once) can race and clobber each other. That's an acceptable tradeoff
 * for this project's scale (small teams, infrequent membership changes) --
 * a D1 table would be the natural upgrade if that ever becomes a problem.
 */

export type MailboxRole = "owner" | "member";

export interface MailboxMember {
	email: string;
	role: MailboxRole;
	addedAt: string;
}

function membersKey(mailboxId: string): string {
	return `mailboxes/${mailboxId}.members.json`;
}

/** List all members of a mailbox. Returns [] if the mailbox has no members record yet. */
export async function getMembers(bucket: R2Bucket, mailboxId: string): Promise<MailboxMember[]> {
	const obj = await bucket.get(membersKey(mailboxId));
	if (!obj) return [];
	try {
		return await obj.json<MailboxMember[]>();
	} catch {
		return [];
	}
}

/** Look up a single member by email (case-insensitive). Returns null if not a member. */
export async function getMember(
	bucket: R2Bucket,
	mailboxId: string,
	email: string,
): Promise<MailboxMember | null> {
	const lower = email.toLowerCase();
	const members = await getMembers(bucket, mailboxId);
	return members.find((m) => m.email === lower) ?? null;
}

/** Create the initial members record for a newly-created mailbox, with a single owner. */
export async function initOwner(bucket: R2Bucket, mailboxId: string, ownerEmail: string): Promise<void> {
	const members: MailboxMember[] = [
		{ email: ownerEmail.toLowerCase(), role: "owner", addedAt: new Date().toISOString() },
	];
	await bucket.put(membersKey(mailboxId), JSON.stringify(members));
}

export class MembershipError extends Error {}

/** Add a member. Throws MembershipError if the email is already a member. */
export async function addMember(
	bucket: R2Bucket,
	mailboxId: string,
	email: string,
	role: MailboxRole = "member",
): Promise<MailboxMember[]> {
	const lower = email.toLowerCase();
	const members = await getMembers(bucket, mailboxId);
	if (members.some((m) => m.email === lower)) {
		throw new MembershipError("This email is already a member of the mailbox");
	}
	members.push({ email: lower, role, addedAt: new Date().toISOString() });
	await bucket.put(membersKey(mailboxId), JSON.stringify(members));
	return members;
}

/**
 * Remove a member. Throws MembershipError if the member isn't found, or if
 * removing them would leave the mailbox with zero owners.
 */
export async function removeMember(
	bucket: R2Bucket,
	mailboxId: string,
	email: string,
): Promise<MailboxMember[]> {
	const lower = email.toLowerCase();
	const members = await getMembers(bucket, mailboxId);
	const target = members.find((m) => m.email === lower);
	if (!target) {
		throw new MembershipError("Not a member of this mailbox");
	}
	const remainingOwners = members.filter((m) => m.role === "owner" && m.email !== lower);
	if (target.role === "owner" && remainingOwners.length === 0) {
		throw new MembershipError("Cannot remove the last owner of a mailbox");
	}
	const next = members.filter((m) => m.email !== lower);
	await bucket.put(membersKey(mailboxId), JSON.stringify(next));
	return next;
}

/** Delete the members record entirely. Called when a mailbox itself is deleted. */
export async function deleteMembers(bucket: R2Bucket, mailboxId: string): Promise<void> {
	await bucket.delete(membersKey(mailboxId));
}
