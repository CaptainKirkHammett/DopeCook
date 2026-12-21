// Daily AI limits. A "use" = one Ask AI or Load 20 more tap (up to 2 AI calls).
//   per device: AI_LIMIT_EDITOR uses with the full password (default 30), AI_LIMIT_VIEWER with the
//               read-only password (default 5)
//   per family: AI_DAILY_TOTAL AI calls in all (default 200), to protect the provider's free quota
import { EDITOR } from './auth.js';

const int = (v, fallback) => {
  const n = Number.parseInt(v, 10);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
};

export function aiLimits(env = process.env) {
  return {
    editor: int(env.AI_LIMIT_EDITOR, 30),
    viewer: int(env.AI_LIMIT_VIEWER, 5),
    totalCalls: int(env.AI_DAILY_TOTAL, 200)
  };
}

/**
 * Decides one use. deviceUses = this device's uses today, totalCalls = everyone's AI calls today,
 * wanted = calls this use would like (2 for a batch of 20). Returns
 * { ok: true, calls, remaining } or { ok: false, reason: 'device' | 'total', limit }.
 */
export function decideUse({ role, deviceUses, totalCalls, wanted = 2, limits = aiLimits() }) {
  const perDevice = role === EDITOR ? limits.editor : limits.viewer;
  if (deviceUses >= perDevice) return { ok: false, reason: 'device', limit: perDevice };
  const callsLeft = limits.totalCalls - totalCalls;
  if (callsLeft < 1) return { ok: false, reason: 'total', limit: limits.totalCalls };
  return { ok: true, calls: Math.min(wanted, callsLeft), remaining: perDevice - deviceUses - 1 };
}

export function limitMessage(decision) {
  return decision.reason === 'device'
    ? `This device has used today's ${decision.limit} AI uses. Try again tomorrow.`
    : "The family's AI limit for today is used up. Try again tomorrow.";
}

/**
 * Backstop counts for when the database is asleep: per server instance, reset each UTC day.
 */
export function memoryCounter() {
  let state = { day: '', devices: new Map(), calls: 0 };
  const today = () => new Date().toISOString().slice(0, 10);
  const fresh = () => {
    if (state.day !== today()) state = { day: today(), devices: new Map(), calls: 0 };
    return state;
  };
  return {
    counts: (deviceId) => ({ deviceUses: fresh().devices.get(deviceId) || 0, totalCalls: fresh().calls }),
    record: (deviceId, calls) => {
      const s = fresh();
      s.devices.set(deviceId, (s.devices.get(deviceId) || 0) + 1);
      s.calls += calls;
    }
  };
}
