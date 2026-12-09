export const LOGIN_MAX_FAILED_ATTEMPTS = 10;
export const LOGIN_WINDOW_MS = 5 * 60 * 1000;
export const LOGIN_LOCKOUT_MS = 5 * 60 * 1000;

export function createLoginRateLimiter({
  maxAttempts = LOGIN_MAX_FAILED_ATTEMPTS,
  windowMs = LOGIN_WINDOW_MS,
  lockoutMs = LOGIN_LOCKOUT_MS,
  nowFn = () => Date.now(),
  enabled,
} = {}) {
  const entries = new Map();

  function isEnabled(cfg) {
    if (typeof enabled === 'boolean') return enabled;
    const env = cfg?.nodeEnv || process.env.NODE_ENV || 'development';
    return env !== 'test';
  }

  function makeKey(ip, username) {
    const cleanIp = String(ip || 'unknown').trim() || 'unknown';
    const cleanUser = String(username || '').trim().toLowerCase();
    return `${cleanIp}::${cleanUser}`;
  }

  function pruneIfExpired(key, now) {
    const entry = entries.get(key);
    if (!entry) return null;
    if (entry.blockedUntil > 0 && now >= entry.blockedUntil) {
      entries.delete(key);
      return null;
    }
    if (entry.blockedUntil === 0 && now - entry.windowStart > windowMs) {
      entries.delete(key);
      return null;
    }
    return entry;
  }

  return {
    check(ip, username, cfg) {
      if (!isEnabled(cfg)) return { blocked: false, retryAfterSec: 0 };
      const key = makeKey(ip, username);
      const now = nowFn();
      const entry = pruneIfExpired(key, now);
      if (entry && entry.blockedUntil > now) {
        const retryAfterSec = Math.max(1, Math.ceil((entry.blockedUntil - now) / 1000));
        return { blocked: true, retryAfterSec };
      }
      return { blocked: false, retryAfterSec: 0 };
    },

    recordFailure(ip, username, cfg) {
      if (!isEnabled(cfg)) return { count: 0, blocked: false };
      const key = makeKey(ip, username);
      const now = nowFn();
      let entry = pruneIfExpired(key, now);
      if (!entry) {
        entry = { count: 0, windowStart: now, blockedUntil: 0 };
        entries.set(key, entry);
      }
      entry.count += 1;
      if (entry.count >= maxAttempts) {
        entry.blockedUntil = now + lockoutMs;
      }
      return { count: entry.count, blocked: entry.blockedUntil > now };
    },

    reset(ip, username) {
      entries.delete(makeKey(ip, username));
    },

    clearAll() {
      entries.clear();
    },
  };
}

export const defaultLoginRateLimiter = createLoginRateLimiter();

export function resetLoginRateLimiter() {
  defaultLoginRateLimiter.clearAll();
}
