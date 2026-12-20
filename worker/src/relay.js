// Decides what a live-session message turns into. Kept apart from the Durable
// Object so it can be tested without the Workers runtime.
const TYPES = new Set(['offer', 'answer', 'ice', 'reps', 'bye']);
const MAX_MESSAGE = 64 * 1024;

/** Returns { to, signal } for a valid message from `role`, or null to drop it. */
export function relay(role, message) {
  if (role !== 'host' && role !== 'viewer') return null;
  if (typeof message !== 'string' || message.length > MAX_MESSAGE) return null;
  let parsed;
  try {
    parsed = JSON.parse(message);
  } catch {
    return null;
  }
  if (!parsed || !TYPES.has(parsed.type)) return null;
  // Only the person paying sends offers and rep counts; only the viewer answers.
  if ((parsed.type === 'offer' || parsed.type === 'reps') && role !== 'host') return null;
  if (parsed.type === 'answer' && role !== 'viewer') return null;
  return { to: role === 'host' ? 'viewer' : 'host', signal: { type: parsed.type, payload: parsed.payload ?? null } };
}
