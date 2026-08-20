<div align="center">
  <h1>X32</h1>
  <p><em>Self-hosted, white-label AI email for teams -- one deploy, your domain, your data.</em></p>
</div>

X32 is a full email client with a built-in AI agent that any team can run
on their own Cloudflare account: send and receive mail on your own domain,
let an AI agent read, search, and draft replies for you, and share mailboxes
with teammates -- each one scoped so a colleague added to Support can't
silently read Billing.

<!-- TODO: add a screenshot or short GIF of the inbox + agent panel here (app/routes/mailbox.tsx, split view with the AgentPanel open on the right, is the representative shot). -->

## Key Features

- **Your domain, your inbox, your infrastructure** -- mail flows through your own Cloudflare account (Email Routing in, Email Service out). Nothing routes through a third-party SaaS mail provider.
- **An AI agent that actually drafts your replies** -- reads incoming email, pulls in the full thread for context, and writes a draft in your voice. It only ever drafts -- sending always requires a human to click Send.
- **Per-mailbox teams, not one shared inbox** -- invite teammates to individual mailboxes with owner/member roles. A member of `support@` can't see `billing@` unless someone with owner access invites them to it.
- **A rich, modern email client, not a bare API** -- threaded conversations, folders, search with operators (`from:`, `is:unread`, `has:attachment`), attachments, and a rich-text composer.
- **Connect your own AI tools via MCP** -- Claude Code, Cursor, and other MCP-aware assistants can read and manage mail directly, scoped to the same per-mailbox permissions as everyone else.
- **Configurable per mailbox** -- custom AI system prompts, persistent chat history, and per-mailbox settings, all independent across mailboxes.

## Architecture

```
┌──────────────┐     ┌──────────────────┐     ┌─────────────────┐
│   Browser    │────>│  Hono Worker     │────>│  MailboxDO      │
│  React SPA   │     │  (API + SSR)     │     │  (SQLite + R2)  │
│  Agent Panel │     │                  │     └─────────────────┘
└──────┬───────┘     │  membership check┼────>┌─────────────────┐
       │             │  (R2: mailbox_   │     │  EmailAgent DO  │
       │ WebSocket   │   members.json)  │     │  (AIChatAgent)  │
       └─────────────┤  /agents/* ──────┼────>│  9 email tools  │
                      │  /mcp ───────────┼────>│  EmailMCP DO    │
                      │                  │     │  Workers AI     │
                      └──────────────────┘     └─────────────────┘
```

Every request -- REST API, the agent's WebSocket, and MCP tool calls alike
-- passes through a membership check before it reaches a mailbox's data.
See [Multi-tenant access model](#multi-tenant-access-model) below.

## Tech Stack

- **Frontend:** React 19, React Router v7, Tailwind CSS, Zustand, TipTap, `@cloudflare/kumo`
- **Backend:** Hono, Cloudflare Workers, Durable Objects (SQLite), R2, Email Routing
- **AI Agent:** Cloudflare Agents SDK (`AIChatAgent`), AI SDK v6, Workers AI (`@cf/moonshotai/kimi-k2.5`), `react-markdown` + `remark-gfm`
- **Auth:** Cloudflare Access (JWT-validated identity) + X32's own per-mailbox membership layer on top

## Multi-tenant access model

This is the main thing X32 adds on top of the open-source project it's
built on. The upstream project's own README was explicit about the gap:
*"any user who passes the shared Cloudflare Access policy can access all
mailboxes in this app by design... there is no per-mailbox authorization."*
That's a reasonable default for a single operator running their own inbox,
but it doesn't work for a product sold to multiple teams or businesses who
each expect their mailboxes to be private from each other.

X32 adds a `mailbox_members` model: every mailbox has an **owner** (whoever
created it) and any number of invited **members**.

- **Owners** can invite or remove members, and delete the mailbox.
- **Members** can read, send, and use the AI agent on that mailbox, but
  can't manage membership or delete it.
- Anyone who isn't a member of a mailbox simply doesn't see it -- not in
  the mailbox list, not through the REST API, not through the AI agent's
  WebSocket connection, and not through the MCP server, even though all of
  those still sit behind the same shared Cloudflare Access policy everyone
  in the org passes.

The membership check is enforced at every entry point into mailbox data,
not just the obvious one:

| Entry point | Where membership is checked |
| --- | --- |
| REST API (`/api/v1/mailboxes/:id/*`) | `requireMailbox` Hono middleware ([workers/lib/mailbox.ts](workers/lib/mailbox.ts)) |
| AI agent WebSocket (`/agents/*`) | Middleware in [workers/app.ts](workers/app.ts), reading the mailbox ID out of the agent URL |
| MCP server (`/mcp`) | Per tool call inside [workers/mcp/index.ts](workers/mcp/index.ts) -- `mailboxId` arrives as a tool argument here, not a URL segment, so the caller's identity is threaded into the Durable Object via `ExecutionContext.props` and checked on every call |

Membership itself is stored in R2, alongside the mailbox's own settings,
rather than in a new D1 database or KV namespace -- see the design-choice
comment at the top of [workers/lib/mailboxMembers.ts](workers/lib/mailboxMembers.ts)
for why, and [TESTING.md](TESTING.md) for the manual test plan that verifies
one tenant genuinely cannot see or touch another's mailbox.

## Setup / Deploy

**Important**: Clicking the 'Deploy to Cloudflare' button is only one part
of setup -- you must also complete the steps below it.

1. Deploy to Cloudflare. The deploy flow provisions R2, Durable Objects, and
   Workers AI automatically. You'll be prompted for **DOMAINS** -- the
   domain you want to receive email for.

   <!-- TODO: this deploy button still points at the upstream cloudflare/agentic-inbox repo. Once X32 is pushed to your own GitHub remote, update the `url` query param below to point at your fork so the button deploys X32, not the original template. -->
   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/cloudflare/agentic-inbox)

2. **Configure Cloudflare Access** -- enable [one-click Access](https://developers.cloudflare.com/changelog/post/2025-10-03-one-click-access-for-workers/) on your Worker under Settings > Domains & Routes, and set the `POLICY_AUD` and `TEAM_DOMAIN` values it shows you as Worker secrets.
3. **Set up Email Routing** -- in the Cloudflare dashboard, add a catch-all rule on your domain forwarding to this Worker.
4. **Enable Email Service** -- required for the `send_email` binding to deliver outbound mail. See [Email Service docs](https://developers.cloudflare.com/email-routing/email-workers/send-email-workers/).
5. **Create your first mailbox** -- visit your deployed app and create a mailbox for an address on your domain. You automatically become its owner; invite teammates from that mailbox's Settings page (see [Multi-tenant access model](#multi-tenant-access-model)).

For the full manual checklist (domain, R2 bucket naming, verifying isolation between two users, etc.), see [DEPLOY-CHECKLIST.md](DEPLOY-CHECKLIST.md).

### Local development

```bash
npm install
npm run dev
```

Cloudflare Access is skipped entirely in local dev, so there's no
`Cf-Access-Authenticated-User-Email` header to read. Copy
`.dev.vars.example` to `.dev.vars` and set `DEV_USER_EMAIL` to give
yourself a stable local identity for testing the membership model -- it
defaults to `dev@localhost` if unset.

1. Set your domain in `wrangler.jsonc`.
2. Create the R2 bucket: `wrangler r2 bucket create x32-inbox`.

### Troubleshooting Access

- `Invalid or expired Access token` -- usually means `POLICY_AUD` or `TEAM_DOMAIN` are wrong. [Turn Access off and back on](https://developers.cloudflare.com/changelog/post/2025-10-03-one-click-access-for-workers/) to get the modal again, and reset the Worker secrets from the values shown there.
- `Cloudflare Access must be configured in production` -- this is intentional: the app refuses to run unprotected in production. Enable Access and set the two secrets above.

## Credits

X32 is a white-label fork of [cloudflare/agentic-inbox](https://github.com/cloudflare/agentic-inbox),
an open-source project by Cloudflare, licensed under Apache 2.0. The
original project's copyright notice is preserved in [LICENSE](LICENSE) as
required by that license; X32's own changes (rebranding, the multi-tenant
access model described above, and this documentation) are additions on top
of that base, not a replacement of it.

## License

Apache 2.0 -- see [LICENSE](LICENSE).
