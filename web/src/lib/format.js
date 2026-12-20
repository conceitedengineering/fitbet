import { EXERCISES } from '@shared/core.js';
export { EXERCISES };

export const pct = (share) => `${Math.round(share * 100)}%`;

export function closesLabel(iso) {
  const d = new Date(iso);
  const diff = d - Date.now();
  const days = Math.round(diff / 86400000);
  const date = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (diff < 0) return `Closed ${date}`;
  if (diff < 3600000) return 'Closes within the hour';
  if (days === 0) return 'Closes today';
  if (days === 1) return 'Closes tomorrow';
  if (days < 8) return `Closes in ${days} days`;
  return `Closes ${date}`;
}

export function exerciseSummary(byExercise) {
  const parts = Object.entries(byExercise)
    .sort((a, b) => b[1] - a[1])
    .map(([ex, reps]) => `${reps} ${EXERCISES[ex]?.label.toLowerCase() ?? ex}`);
  return parts.length ? parts.join(', ') : 'nothing yet';
}

export const initial = (name) => (name || '?').slice(0, 1).toUpperCase();
