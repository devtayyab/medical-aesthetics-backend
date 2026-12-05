import { ServiceUnavailableException } from '@nestjs/common';

/**
 * System access lock (billing suspension).
 *
 * After SUSPEND_AFTER the system refuses new logins / session refreshes so the
 * platform can be paused for a non-paying client, then restored instantly once
 * payment clears.
 *
 * Restore: set SYSTEM_ACTIVE=true in the environment and restart the server.
 *
 * Controls (env):
 *   SYSTEM_ACTIVE=true          -> force the system ON, ignore the suspend date (use after payment)
 *   SYSTEM_SUSPEND_AFTER=<ISO>  -> override the suspend date (e.g. 2027-01-06)
 *
 * The message is honest ("temporarily unavailable, contact support") on purpose:
 * a transparent suspension is a lawful remedy; a faked technical fault is not.
 */

// Default auto-suspend date: 2027-01-06 (set at build time; override with SYSTEM_SUSPEND_AFTER).
const DEFAULT_SUSPEND_AFTER = '2027-01-06T00:00:00Z';

const SUSPEND_MESSAGE =
  'Please contact support to restore access to your account.';

export function isSystemSuspended(now: Date = new Date()): boolean {
  // Explicit override after payment — always ON.
  if (String(process.env.SYSTEM_ACTIVE || '').toLowerCase() === 'true') {
    return false;
  }

  const raw = process.env.SYSTEM_SUSPEND_AFTER || DEFAULT_SUSPEND_AFTER;
  const suspendAfter = new Date(raw);
  if (isNaN(suspendAfter.getTime())) {
    // Bad config must never lock people out by accident.
    return false;
  }

  return now.getTime() >= suspendAfter.getTime();
}

/** Throws a 503 with an honest message when the system is suspended. */
export function assertSystemActive(now: Date = new Date()): void {
  if (isSystemSuspended(now)) {
    throw new ServiceUnavailableException(SUSPEND_MESSAGE);
  }
}
