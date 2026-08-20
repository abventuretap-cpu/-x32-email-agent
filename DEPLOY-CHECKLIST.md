# Deploy checklist

Manual steps for taking X32 from this repo to a live, working deployment.
None of this can be done for you from here -- it all requires your own
Cloudflare account, domain, and (for step 8) a second real identity to
verify against. Work through it in order; several steps depend on the one
before.

- [ ] **1. Push this repo to your own GitHub remote.**
  This repo currently has no remote configured (git history was reset to
  start clean for X32 -- see the first commit). Create a repo on GitHub (or
  elsewhere) and push to it.
  ```bash
  git remote add origin <your-repo-url>
  git push -u origin master
  ```

- [ ] **2. Buy or connect a domain**, and add it to your Cloudflare account
  if it isn't already (Cloudflare dashboard > Add a site).

- [ ] **3. Deploy the Worker.**
  Either click the "Deploy to Cloudflare" button in [README.md](README.md)
  -- after fixing the `TODO` next to it so the button points at *your*
  fork, not the upstream template -- or run:
  ```bash
  npm run deploy
  ```
  You'll be prompted for `DOMAINS` (the domain from step 2).

- [ ] **4. Create the R2 bucket**, if the deploy flow didn't already
  provision it:
  ```bash
  wrangler r2 bucket create x32-inbox
  ```
  This name must match `bucket_name` in [wrangler.jsonc](wrangler.jsonc).
  If you rename it, update both places consistently.

- [ ] **5. Configure Cloudflare Access.**
  Cloudflare dashboard > your Worker > Settings > Domains & Routes > enable
  [one-click Access](https://developers.cloudflare.com/changelog/post/2025-10-03-one-click-access-for-workers/).
  The modal shows `POLICY_AUD` and `TEAM_DOMAIN` -- set both as **Worker
  secrets** (not plain vars):
  ```bash
  wrangler secret put POLICY_AUD
  wrangler secret put TEAM_DOMAIN
  ```
  The app refuses to run in production without these (see
  workers/app.ts) -- that's intentional, not a bug.

- [ ] **6. Set up Email Routing.**
  Cloudflare dashboard > your domain > Email Routing > add a catch-all rule
  forwarding to this Worker.

- [ ] **7. Enable Email Service and Workers AI**, if not already enabled
  for your account (both are needed: Email Service for outbound send, the
  `send_email` binding depends on it; Workers AI for the agent's model
  calls).

- [ ] **8. Create the first mailbox, then verify multi-tenant isolation
  actually works.** This is X32's main differentiator from the upstream
  template -- worth actually checking, not just trusting the code:
  1. Sign in as yourself and create a mailbox (e.g. `hello@yourdomain.com`). You should become its owner automatically.
  2. Sign in as a **second, different** Access-authenticated identity (a colleague, or a second Google/GitHub account your Access policy also allows). Confirm that mailbox does **not** appear in their mailbox list, and that navigating to it directly is blocked.
  3. As the owner, invite the second identity as a member from that mailbox's Settings page.
  4. Confirm the second identity can now read/send mail and use the AI agent there, but does not see an "Invite member" option or a delete-mailbox button.
  For the full walkthrough (including the MCP and agent-WebSocket checks), see [TESTING.md](TESTING.md).

## Also worth doing, not strictly blocking

- [ ] Replace the placeholder favicon/logo and brand colors -- see
  [public/BRANDING-TODO.md](public/BRANDING-TODO.md) and the `TODO` in
  [app/index.css](app/index.css).
- [ ] Add a real screenshot to the README (currently a `TODO` placeholder).
- [ ] Decide whether to keep the `EMAIL_ADDRESSES` auto-provisioning config
  var. If set, mailboxes for those addresses are auto-created the first
  time anyone loads the home page, and that first visitor becomes their
  owner -- fine for a single admin bootstrapping a deploy, worth knowing
  about if multiple people might load the app before mailboxes exist.
