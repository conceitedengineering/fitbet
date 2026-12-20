import { cn } from '@/lib/utils';
import { pct } from '@/lib/format';

const W = 320;
const H = 96;
const SLOTS = 8;
const HEIGHTS = [88, 80, 72, 64, 58, 52, 46, 40];

/**
 * The odds as a loaded barbell: blue plates for yes on the left, red for no on
 * the right, heaviest next to the collar the way a real bar is loaded.
 */
export function Barbell({ pools, size = 'default', className }) {
  const total = pools.total || 0;
  const load = (effort) => (total === 0 ? 0 : Math.max(effort > 0 ? 1 : 0, Math.round((effort / total) * SLOTS)));
  const c = W / 2;
  const sides = [
    ['yes', -1, 'var(--yes)'],
    ['no', 1, 'var(--no)'],
  ];
  const yes = pools.yesShare;
  const big = size === 'lg';
  return (
    <div
      role="img"
      aria-label={`${pct(yes)} chance of yes, ${pct(1 - yes)} chance of no`}
      className={cn(big ? 'grid grid-cols-2 gap-x-4 gap-y-2' : 'grid grid-cols-[auto_1fr_auto] items-center gap-3', className)}
    >
      <Odds side="yes" share={yes} big={big} />
      <svg viewBox={`0 0 ${W} ${H}`} className={cn('block h-auto w-full', big && 'col-span-2 row-start-2')} aria-hidden="true">
        <rect x={6} y={H / 2 - 3} width={W - 12} height={6} rx={3} fill="var(--foreground)" />
        <rect x={c - 3} y={H / 2 - 9} width={6} height={18} rx={1} fill="var(--foreground)" />
        {sides.map(([side, dir, colour]) => {
          const n = load(pools[side].effort);
          let x = c + dir * 23;
          const plates = [];
          for (let i = 0; i < n; i++) {
            const ph = HEIGHTS[i];
            plates.push(<rect key={i} x={dir < 0 ? x - 13 : x} y={(H - ph) / 2} width={13} height={ph} rx={3} fill={colour} />);
            x += dir * 15.5;
          }
          return (
            <g key={side}>
              <rect x={dir < 0 ? c - 20 : c + 14} y={H / 2 - 13} width={6} height={26} rx={1.5} fill="var(--muted-foreground)" />
              {plates}
            </g>
          );
        })}
      </svg>
      <Odds side="no" share={1 - yes} big={big} />
    </div>
  );
}

function Odds({ side, share, big }) {
  return (
    <div className={cn('font-display leading-[0.9] font-extrabold whitespace-nowrap', big ? 'text-6xl' : 'text-3xl', side === 'yes' ? 'text-yes-ink' : 'text-no-ink text-right')}>
      {pct(share)}
      <span className="text-muted-foreground block font-sans text-xs font-semibold tracking-normal">{side}</span>
    </div>
  );
}
