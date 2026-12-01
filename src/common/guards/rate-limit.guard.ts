import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

/**
 * Small request limiter for the public routes that can be abused without logging in
 * (password-reset emails, registration, slot holds, guest bookings, gift-card guesses).
 *
 * In memory: the API runs as one process, and losing the counters on a restart is harmless.
 *
 *   @UseGuards(RateLimitGuard)
 *   @RateLimit({ name: 'forgot', limit: 5, windowSec: 900 }, { name: 'forgot-mail', limit: 3, windowSec: 900, by: 'email' })
 */
export interface RateLimitRule {
  /** Separate counter per name. */
  name: string;
  /** Requests allowed inside the window. */
  limit: number;
  windowSec: number;
  /** What is counted: the caller's address (default), the email in the body, or the logged-in user. */
  by?: 'ip' | 'email' | 'user';
}

export const RATE_LIMIT_KEY = 'rateLimitRules';
export const RateLimit = (...rules: RateLimitRule[]) => SetMetadata(RATE_LIMIT_KEY, rules);

/** The BeautyDoctors team and clinic accounts work all day from one office address: never limited. */
const UNLIMITED_ROLES = ['admin', 'super_admin', 'manager', 'salesperson', 'clinic_owner', 'doctor', 'secretariat'];

const hits = new Map<string, number[]>();
let lastSweep = Date.now();

function sweep(now: number) {
  if (now - lastSweep < 5 * 60 * 1000 && hits.size < 20000) return;
  lastSweep = now;
  for (const [key, times] of hits) {
    // No rule looks further back than a day.
    if (!times.length || now - times[times.length - 1] > 24 * 60 * 60 * 1000) hits.delete(key);
  }
}

/**
 * The visitor's address, or null when it cannot be told apart from the proxy in front of the API
 * (a private or loopback address). Without a real address everybody would share one counter and
 * ordinary customers would be locked out, so the address rule is skipped in that case.
 */
export function publicClientIp(req: any): string | null {
  const raw = String(req?.ip || req?.socket?.remoteAddress || '').replace(/^::ffff:/i, '').trim().toLowerCase();
  if (!raw) return null;
  if (raw === '::1' || raw === 'localhost') return null;
  if (/^(127\.|10\.|192\.168\.|169\.254\.)/.test(raw)) return null;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(raw)) return null;
  if (/^(fc|fd|fe80)/.test(raw)) return null;
  return raw;
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const rules = this.reflector.getAllAndOverride<RateLimitRule[]>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!rules || rules.length === 0) return true;

    const req = context.switchToHttp().getRequest();
    const role = String(req?.user?.role || '').toLowerCase();
    if (UNLIMITED_ROLES.includes(role)) return true;

    const now = Date.now();
    sweep(now);

    // Check every rule before counting, so a refused request does not use up the other counters.
    const counted: Array<{ key: string; recent: number[] }> = [];
    for (const rule of rules) {
      let subject: string | null = null;
      if (rule.by === 'email') {
        const email = String(req?.body?.email || '').trim().toLowerCase();
        subject = email || null;
      } else if (rule.by === 'user') {
        subject = req?.user?.id ? String(req.user.id) : publicClientIp(req);
      } else {
        subject = publicClientIp(req);
      }
      if (!subject) continue;

      const key = `${rule.name}|${subject}`;
      const windowMs = rule.windowSec * 1000;
      const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
      if (recent.length >= rule.limit) {
        hits.set(key, recent);
        const retryAfter = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
        try {
          context.switchToHttp().getResponse()?.setHeader?.('Retry-After', String(retryAfter));
        } catch {
          // header is a courtesy only
        }
        throw new HttpException(
          {
            statusCode: HttpStatus.TOO_MANY_REQUESTS,
            code: 'RATE_LIMITED',
            message: 'Πάρα πολλές προσπάθειες. Δοκιμάστε ξανά σε λίγο. / Too many attempts. Please try again in a little while.',
            retryAfterSeconds: retryAfter,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      counted.push({ key, recent });
    }
    for (const c of counted) {
      c.recent.push(now);
      hits.set(c.key, c.recent);
    }
    return true;
  }
}
