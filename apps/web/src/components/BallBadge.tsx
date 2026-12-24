import type { BallLabel } from '../types';

export function getBallBadgeClasses(item: {
  wicket: boolean;
  runs: number;
  boundary: 4 | 6 | 0;
  extraType: string;
}): string {
  if (item.wicket) {
    return 'bg-rose-500/20 text-rose-400 border-rose-500/50 font-bold';
  }
  if (item.boundary === 6) {
    return 'bg-amber-500/20 text-amber-300 border-amber-500/50 font-bold';
  }
  if (item.boundary === 4) {
    return 'bg-sky-500/20 text-sky-300 border-sky-500/50 font-bold';
  }
  if (item.extraType !== 'none') {
    return 'bg-violet-500/20 text-violet-300 border-violet-500/45 font-semibold';
  }
  if (item.runs === 0) {
    return 'bg-slate-500/15 text-slate-400 border-slate-500/30';
  }
  return 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30 font-semibold';
}

export function BallBadge({
  pill,
  isNew = false,
  size = 'sm',
}: {
  pill: BallLabel;
  isNew?: boolean;
  size?: 'sm' | 'md';
}) {
  const colorClasses = getBallBadgeClasses(pill);
  const sizeClasses =
    size === 'md'
      ? 'h-8 min-w-8 px-2 text-xs'
      : 'h-7 min-w-7 px-1.5 text-[11px]';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-md border tabular-nums ${sizeClasses} ${colorClasses} ${
        isNew ? 'animate-ball-pop' : ''
      }`}
    >
      {pill.label}
    </span>
  );
}
