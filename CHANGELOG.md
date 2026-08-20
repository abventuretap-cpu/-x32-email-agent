# Changelog

All notable changes to X32 relative to the upstream
[cloudflare/agentic-inbox](https://github.com/cloudflare/agentic-inbox)
project it's forked from.

## Unreleased

### Added

- Per-mailbox multi-tenant access control: a `mailbox_members` model
  (owner/member roles) enforced across the REST API, the AI agent's
  WebSocket connection, and the MCP server -- see the README's
  [Multi-tenant access model](README.md#multi-tenant-access-model) section
  and [TESTING.md](TESTING.md) for the manual test plan.
- "Invite member" / member management UI on the mailbox Settings page,
  owner-only.
- `DEV_USER_EMAIL` local-dev variable to simulate an authenticated identity
  when developing against the membership model (Cloudflare Access is
  skipped entirely in local dev).
- `TESTING.md`, `CHANGELOG.md`, `DEPLOY-CHECKLIST.md`, and
  `public/BRANDING-TODO.md`.

### Changed

- Rebranded throughout (package metadata, worker name, page title, MCP
  server name, README) from "Agentic Inbox" to "X32".
- Brand color extracted into CSS custom properties
  (`--x32-color-primary`, `--x32-color-primary-hover`,
  `--x32-color-secondary`, `--x32-color-accent` in `app/index.css`), mapped
  onto the underlying Kumo design tokens so the whole UI can be retinted
  from one place. Currently placeholder values -- see the `TODO` there.
- R2 bucket name changed from `agentic-inbox` to `x32-inbox`.
- The mailbox list (home screen) now always reflects the caller's actual
  membership rather than the raw `EMAIL_ADDRESSES` config, so mailboxes
  the caller isn't a member of are never shown.
- README rewritten as a portfolio case study: value proposition, business-
  facing feature list, architecture diagram (updated with the membership
  check and `EmailMCP` DO), tech stack, the multi-tenant access model as
  the headline addition, and Credits.

### Removed

- `demo_app.png` -- the upstream screenshot showed a real Cloudflare
  employee's inbox and the old branding, so it wasn't reusable here. A
  replacement screenshot is a TODO (see README).

### Fixed

- A stale code comment in `workers/app.ts` claiming "any teammate who
  passes Access can access all mailboxes by design" -- that was true of
  the upstream project and is no longer true of X32.
