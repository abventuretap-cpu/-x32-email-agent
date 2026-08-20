// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

export interface Env extends Cloudflare.Env {
	POLICY_AUD: string;
	TEAM_DOMAIN: string;
	/** Local-dev-only fallback identity for the multi-tenant membership model. See workers/lib/auth.ts. */
	DEV_USER_EMAIL?: string;
}
