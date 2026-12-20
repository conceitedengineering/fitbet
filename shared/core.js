// Pure market logic shared by the server and the browser.
// Nothing in here touches the database, the network or the clock.

/**
 * Exercises you can stake. `weight` converts reps into effort points so a
 * market can mix exercises: one pull-up is worth about three push-ups.
 */
export const EXERCISES = {
  pushups: { label: 'Push-ups', singular: 'push-up', weight: 1 },
  pullups: { label: 'Pull-ups', singular: 'pull-up', weight: 3 },
  burpees: { label: 'Burpees', singular: 'burpee', weight: 2 },
  dips: { label: 'Dips', singular: 'dip', weight: 2 },
  squats: { label: 'Air squats', singular: 'air squat', weight: 0.5 },
  situps: { label: 'Sit-ups', singular: 'sit-up', weight: 0.5 },
};

export const SIDES = ['yes', 'no'];
export const MIN_REPS = 1;
export const MAX_REPS = 500;

export function isExercise(key) {
  return Object.prototype.hasOwnProperty.call(EXERCISES, key);
}

export function effort(exercise, reps) {
  if (!isExercise(exercise)) throw new Error(`Unknown exercise: ${exercise}`);
  return reps * EXERCISES[exercise].weight;
}

export function repLabel(exercise, reps) {
  const ex = EXERCISES[exercise];
  if (!ex) return `${reps} reps`;
  return `${reps} ${reps === 1 ? ex.singular : ex.label.toLowerCase()}`;
}

/** Checks a new stake. Returns an error message, or null when it is fine. */
export function validateStake({ side, exercise, reps }) {
  if (!SIDES.includes(side)) return 'Pick yes or no.';
  if (!isExercise(exercise)) return 'Pick an exercise.';
  if (!Number.isInteger(reps)) return 'Reps must be a whole number.';
  if (reps < MIN_REPS || reps > MAX_REPS) return `Stake between ${MIN_REPS} and ${MAX_REPS} reps.`;
  return null;
}

/**
 * Totals for each side of a market.
 * Returns { yes: { effort, bettors, byExercise }, no: {...}, total, yesShare }.
 * yesShare is the implied chance of yes (0..1); 0.5 when nobody has bet.
 */
export function pools(bets) {
  const side = () => ({ effort: 0, bettors: new Set(), byExercise: {} });
  const out = { yes: side(), no: side() };
  for (const b of bets) {
    const p = out[b.side];
    if (!p) continue;
    p.effort += effort(b.exercise, b.reps);
    p.bettors.add(b.userId);
    p.byExercise[b.exercise] = (p.byExercise[b.exercise] || 0) + b.reps;
  }
  const total = out.yes.effort + out.no.effort;
  return {
    yes: { ...out.yes, bettors: out.yes.bettors.size },
    no: { ...out.no, bettors: out.no.bettors.size },
    total,
    yesShare: total === 0 ? 0.5 : out.yes.effort / total,
  };
}

/**
 * What a stake would earn if its side wins: the share of the other side's
 * effort that would be owed to you, in effort points (push-up equivalents).
 */
export function projectedReturn(bets, side, exercise, reps) {
  const p = pools(bets);
  const mine = effort(exercise, reps);
  const winners = p[side].effort + mine;
  const losers = p[side === 'yes' ? 'no' : 'yes'].effort;
  if (winners === 0) return 0;
  return (mine / winners) * losers;
}

/**
 * Split `total` whole reps across weights with the largest-remainder method,
 * so the parts always add up to exactly `total`. Ties go to the earlier key.
 * `weights` is an array of [key, weight].
 */
export function apportion(total, weights) {
  const sum = weights.reduce((s, [, w]) => s + w, 0);
  if (total <= 0 || sum <= 0) return weights.map(([k]) => [k, 0]);
  const raw = weights.map(([k, w], i) => {
    const exact = (total * w) / sum;
    return { k, i, floor: Math.floor(exact), rem: exact - Math.floor(exact) };
  });
  let left = total - raw.reduce((s, r) => s + r.floor, 0);
  const order = [...raw].sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (const r of order) {
    if (left <= 0) break;
    r.floor += 1;
    left -= 1;
  }
  return raw.map((r) => [r.k, r.floor]);
}

/**
 * Settle a market.
 *
 * Every loser owes the reps they staked, in the exercise they staked. Those
 * reps are split between the winners in proportion to each winner's effort.
 * A void outcome, or a market with no winners or no losers, settles to nothing.
 *
 * bets: [{ userId, side, exercise, reps }]
 * outcome: 'yes' | 'no' | 'void'
 * returns: [{ debtorId, creditorId, exercise, reps }] sorted for stable output
 */
export function settle(bets, outcome) {
  if (outcome === 'void') return [];
  if (!SIDES.includes(outcome)) throw new Error(`Unknown outcome: ${outcome}`);

  const winnerEffort = new Map();
  const loserStakes = new Map(); // `${userId}|${exercise}` -> { userId, exercise, reps }
  for (const b of bets) {
    if (b.side === outcome) {
      winnerEffort.set(b.userId, (winnerEffort.get(b.userId) || 0) + effort(b.exercise, b.reps));
    } else {
      const key = `${b.userId}|${b.exercise}`;
      const stake = loserStakes.get(key) || { userId: b.userId, exercise: b.exercise, reps: 0 };
      stake.reps += b.reps;
      loserStakes.set(key, stake);
    }
  }
  if (winnerEffort.size === 0 || loserStakes.size === 0) return [];

  const winners = [...winnerEffort.entries()].sort((a, b) => cmp(a[0], b[0]));
  const out = [];
  for (const { userId: debtorId, exercise, reps } of loserStakes.values()) {
    const creditors = winners.filter(([id]) => id !== debtorId);
    for (const [creditorId, share] of apportion(reps, creditors)) {
      if (share > 0) out.push({ debtorId, creditorId, exercise, reps: share });
    }
  }
  return out.sort(
    (a, b) => cmp(a.debtorId, b.debtorId) || cmp(a.creditorId, b.creditorId) || cmp(a.exercise, b.exercise)
  );
}

function cmp(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
