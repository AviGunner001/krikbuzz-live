import type { BallLabel } from '../types';

export function getBallBadgeClasses(item: {
  wicket: boolean;
  runs: number;
  boundary: 4 | 6 | 0;
  extraType: string;
}): string {
  if (item.wicket) {
    return 'bg-[#f25f36] text-[#1a1a1a] border-[#f25f36] font-extrabold';
  }
  if (item.boundary === 6) {
    return 'bg-[#faeed9] text-[#1a1a1a] border-[#f25f36] font-extrabold';
  }
  if (item.boundary === 4) {
    return 'bg-[#f25f36]/15 text-[#f25f36] border-[#f25f36] font-extrabold';
  }
  if (item.extraType !== 'none') {
    return 'border-dashed border-[#f25f36]/70 bg-[#eb663d]/15 font-bold';
  }
  if (item.runs === 0) {
    return 'opacity-70 border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-medium';
  }
  return 'border-[var(--border-strong)] bg-[var(--bg-elevated)] font-bold';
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
      className={`inline-flex shrink-0 items-center justify-center rounded-none border tabular-nums font-fb-mono transition-transform duration-200 ${sizeClasses} ${colorClasses} ${
        isNew ? 'animate-ball-pop' : ''
      }`}
    >
      {pill.label}
    </span>
  );
}
