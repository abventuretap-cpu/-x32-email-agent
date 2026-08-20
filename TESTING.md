# Testing X32's multi-tenant access control

X32 adds a per-mailbox membership model on top of Cloudflare Access (see the
[Per-mailbox access](README.md#per-mailbox-access) section of the README).
There's no automated test suite for this yet -- this is a manual test plan
for verifying the core guarantee: **a user who is not a member of a mailbox
cannot see it or act on it, even though they pass the same Access policy as
everyone else.**

Run this after any change to `workers/lib/mailboxMembers.ts`,
`workers/lib/mailbox.ts`, `workers/app.ts`, or `workers/mcp/index.ts`.

## Setup

You need two distinct identities to test isolation. Pick one:

- **Deployed environment (authoritative):** two real Cloudflare Access
  identities (e.g. two Google/GitHub accounts both allowed by your Access
  policy). This is the only way to test the full path end-to-end, including
  Access's own JWT validation.
- **Local dev (partial):** set `DEV_USER_EMAIL` in `.dev.vars` to simulate
  "User A", run the checks below, then change it to a different address and
  restart `npm run dev` to simulate "User B". This exercises the membership
  logic (R2 storage, the Hono middleware, the MCP/agent gating) but not
  Access's JWT validation itself, since Access is skipped entirely in dev.

Call the two identities **A** (`a@example.com`) and **B** (`b@example.com`)
below. A creates a mailbox; B should be locked out of it until invited.

## 1. Mailbox creation makes the creator the owner

1. As **A**, create a mailbox (`test-a@yourdomain.com`).
2. `GET /api/v1/mailboxes` as A should include it with `"role": "owner"`.
3. Check R2 (via `wrangler r2 object get x32-inbox mailboxes/test-a@yourdomain.com.members.json`, or the Cloudflare dashboard) -- it should contain a single entry: A, role `owner`.

## 2. A non-member can't see or reach the mailbox

As **B**, with the mailbox from step 1 still only owned by A:

1. `GET /api/v1/mailboxes` -- the mailbox must **not** appear in the list.
2. `GET /api/v1/mailboxes/test-a@yourdomain.com` -- expect **403**.
3. `GET /api/v1/mailboxes/test-a@yourdomain.com/emails?folder=inbox` -- expect **403**.
4. In the UI, navigating directly to `/mailbox/test-a@yourdomain.com/emails/inbox` should not render the inbox (the API calls behind it 403).
5. Open the agent panel's WebSocket manually (or via the UI on that mailbox) -- the `/agents/email-agent/test-a@yourdomain.com` connection should be rejected (403), not silently connect.
6. Connect an MCP client (e.g. Claude Code) as B and call `list_mailboxes` -- `test-a@yourdomain.com` must **not** be in the result.
7. As B via MCP, call `list_emails` (or any other tool) with `mailboxId: "test-a@yourdomain.com"` directly -- expect an MCP error result (`isError: true`), not the mailbox's emails.

## 3. Inviting a member grants exactly the right access

1. As **A**, go to the mailbox's Settings page and invite B as `member`.
2. As **B**, `GET /api/v1/mailboxes` now includes the mailbox with `"role": "member"`.
3. As B, reading/searching/sending email in that mailbox and using the AI agent should all work.
4. As B, the "Invite member" button and the remove-member (trash) icon in Settings should not be visible/enabled -- members can't manage membership.
5. As B, `POST /api/v1/mailboxes/test-a@yourdomain.com/members` (inviting someone else) should 403 even if called directly against the API.
6. As B, `DELETE /api/v1/mailboxes/test-a@yourdomain.com` should 403.
7. As B, the delete-mailbox button (home screen) should not be visible.

## 4. Owner-only actions are actually owner-only

1. As **A**, remove B from the mailbox -- confirm B loses access (repeat step 2's checks for B).
2. As A, invite a second owner (`c@example.com`, role `owner`).
3. As A, remove yourself. This should succeed (there's still one owner left: C).
4. As A (now removed), confirm you've lost access the same way B did in step 2.
5. As **C**, try to remove themselves as the sole remaining owner -- expect a 400 with "Cannot remove the last owner", and the members list unchanged.

## 5. Mailbox deletion cleans up membership

1. As an owner, delete a mailbox.
2. Confirm `mailboxes/{id}.members.json` no longer exists in R2.
3. Re-creating a mailbox at the same address should make the *new* creator its owner, not silently inherit the old membership list.

## Known limitations to be aware of, not bugs to "fix" blindly

- Membership is stored in R2 (see the design-choice comment at the top of
  `workers/lib/mailboxMembers.ts`), which is eventually consistent and has
  no transactions. Two concurrent membership writes to the *same* mailbox
  (e.g. two invites fired at once) can race. Fine at this project's scale;
  would need a D1 table with real transactions to fully close.
- `GET /api/v1/mailboxes` checks membership by issuing one R2 read per
  mailbox in parallel. This is fine for the small number of mailboxes a
  team/small business will actually have, but doesn't scale to thousands of
  mailboxes -- a reverse index (`users/{email}.json` listing mailbox ids)
  would be the next step if that ever matters.
