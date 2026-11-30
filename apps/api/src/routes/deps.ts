import type { Config } from '../config.js';
import type { Pool } from '../db/pool.js';
import type { EmailAdapter } from '../email/types.js';
import type { AvatarReportLimits } from '../napster/reports.js';
import type { PayPalAdapter } from '../paypal/types.js';

export interface RouteDeps {
  pool: Pool;
  config: Config;
  /** Null when PayPal is not configured; routes that need it answer 503. */
  paypal: PayPalAdapter | null;
  /** Null when email is not configured. Tests inject a fake; browsers cannot select it. */
  email: EmailAdapter | null;
  /** Test-only override for the avatar report storage caps; runtime uses reports.ts constants. */
  avatarReportLimits?: AvatarReportLimits;
}
