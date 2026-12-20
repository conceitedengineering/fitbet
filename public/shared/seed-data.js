// Demo people and markets. Used by `npm run seed` and by the web demo on first load.
// `closes` is days from now; negative means already closed.

export const PEOPLE = [
  ['maya', 'Maya'],
  ['theo', 'Theo'],
  ['ines', 'Ines'],
  ['kofi', 'Kofi'],
  ['rumi', 'Rumi'],
];

export const OPEN_MARKETS = [
  {
    by: 'theo',
    question: 'Will Theo run a 5K in under 25 minutes before February?',
    details: 'Counts if his running app shows a 5K under 25:00 before Feb 1. Treadmill runs do not count.',
    closes: 10,
    bets: [['theo', 'yes', 'pushups', 50], ['maya', 'no', 'pushups', 40], ['kofi', 'no', 'burpees', 15], ['ines', 'yes', 'squats', 60]],
  },
  {
    by: 'maya',
    question: 'Will it rain in San Francisco on New Year’s Day?',
    details: 'Resolves yes if SFO records any measurable rain on January 1.',
    closes: 11,
    bets: [['maya', 'yes', 'pullups', 10], ['rumi', 'no', 'pushups', 25], ['theo', 'no', 'situps', 40]],
  },
  {
    by: 'ines',
    question: 'Will the group chat pass 1,000 messages this week?',
    details: 'Counted from Monday morning to Sunday night.',
    closes: 4,
    bets: [['ines', 'yes', 'dips', 20], ['kofi', 'yes', 'pushups', 30], ['maya', 'no', 'pushups', 30]],
  },
  {
    by: 'kofi',
    question: 'Will Rumi finish the 30-day plank challenge?',
    details: 'Rumi posts a plank every day. One missed day and it resolves no.',
    closes: 18,
    bets: [],
  },
];

/** Already resolved, so the ledger has reps owed on first look. The first debt starts out paid. */
export const SETTLED_MARKET = {
  by: 'rumi',
  question: 'Will Kofi make it to the 6 AM climbing session?',
  details: 'He said he would. We will see.',
  closes: -2,
  resolvedDaysAgo: 1,
  outcome: 'no',
  bets: [['kofi', 'yes', 'pullups', 12], ['rumi', 'no', 'pushups', 20], ['maya', 'no', 'burpees', 10], ['theo', 'yes', 'pushups', 25]],
};
