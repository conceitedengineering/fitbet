// Counts push-ups and pull-ups from body landmarks (MediaPipe Pose's 33-point
// layout, coordinates 0..1 with y pointing down). Pure functions, no camera here,
// so the counting rules can be tested with made-up poses.
//
// It helps the person approving; it doesn't replace them. They still watch the video.

export const CV_EXERCISES = ['pushups', 'pullups'];
export const supportsCv = (exercise) => CV_EXERCISES.includes(exercise);

const L = { nose: 0, lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16 };
const MIN_VISIBILITY = 0.5;
const MIN_REP_MS = 350; // faster than this is jitter, not a rep

/** Angle at b, in degrees, between the lines b→a and b→c. */
export function angle(a, b, c) {
  const v1 = [a.x - b.x, a.y - b.y];
  const v2 = [c.x - b.x, c.y - b.y];
  const dot = v1[0] * v2[0] + v1[1] * v2[1];
  const len = Math.hypot(...v1) * Math.hypot(...v2);
  if (!len) return 180;
  return (Math.acos(Math.max(-1, Math.min(1, dot / len))) * 180) / Math.PI;
}

const seen = (p) => p && (p.visibility ?? 1) >= MIN_VISIBILITY;

/** Elbow angle of whichever arm the camera sees best, or null if neither is clear. */
export function elbowAngle(lm) {
  const arms = [
    [lm[L.lShoulder], lm[L.lElbow], lm[L.lWrist]],
    [lm[L.rShoulder], lm[L.rElbow], lm[L.rWrist]],
  ].filter((arm) => arm.every(seen));
  if (!arms.length) return null;
  const score = (arm) => Math.min(...arm.map((p) => p.visibility ?? 1));
  const best = arms.sort((a, b) => score(b) - score(a))[0];
  return angle(...best);
}

/**
 * Push-up: arms straight (over 150°) is the top, elbows bent under 100° is the
 * bottom. A rep counts when you come back up from the bottom.
 * Pull-up: hanging with arms straight (over 150°) is the bottom; chin above the
 * hands with elbows bent under 110° is the top. A rep counts when you reach the
 * top, and the next one needs you to hang again first.
 */
export function createRepCounter(exercise) {
  if (!supportsCv(exercise)) throw new Error(`No camera counting for ${exercise}`);
  let count = 0;
  let phase = 'start';
  let smooth = null;
  let lastRepAt = -Infinity;

  function update(landmarks, t = 0) {
    if (!landmarks?.length) return state(false);
    const raw = elbowAngle(landmarks);
    if (raw == null) return state(false);
    smooth = smooth == null ? raw : smooth * 0.4 + raw * 0.6;
    const a = smooth;

    if (exercise === 'pushups') {
      if (a > 150) {
        if (phase === 'down' && t - lastRepAt >= MIN_REP_MS) {
          count += 1;
          lastRepAt = t;
        }
        phase = 'up';
      } else if (a < 100 && phase === 'up') {
        phase = 'down';
      }
    } else {
      const nose = landmarks[L.nose];
      const wrists = [landmarks[L.lWrist], landmarks[L.rWrist]].filter(seen);
      const chinOver = seen(nose) && wrists.length > 0 && nose.y < Math.min(...wrists.map((w) => w.y)) + 0.02;
      if (a > 150) phase = 'hang';
      else if (phase === 'hang' && a < 110 && chinOver && t - lastRepAt >= MIN_REP_MS) {
        count += 1;
        lastRepAt = t;
        phase = 'top';
      }
    }
    return state(true);
  }

  function state(tracking) {
    return { count, phase, tracking, angle: smooth == null ? null : Math.round(smooth) };
  }

  return { update, get count() { return count; } };
}
