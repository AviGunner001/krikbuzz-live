import { Sparkles } from 'lucide-react';
import type { BallEvent, InningsSummaryEvent } from '../types';
import { BallBadge } from './BallBadge';

interface LiveFeedTabProps {
  balls: BallEvent[];
  summaries: InningsSummaryEvent[];
  loading: boolean;
  newestBallSeq: number | null;
}

export function LiveFeedTab({ balls, summaries, loading, newestBallSeq }: LiveFeedTabProps) {
  if (loading && balls.length === 0) {
    return (
      <div className="space-y-2.5">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-16 rounded-xl border animate-pulse"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          />
        ))}
      </div>
    );
  }

  if (balls.length === 0) {
    return (
      <div
        className="rounded-xl border p-6 text-center text-sm"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
      >
        Waiting for the first delivery...
      </div>
    );
  }

  // Newest on top
  const reversed = [...balls].reverse();

  return (
    <div className="space-y-3">
      {/* AI Innings Summaries (G2) */}
      {summaries.map((sum) => (
        <div
          key={`${sum.cycle}-${sum.innings}`}
          className="rounded-xl border border-emerald-500/35 p-3.5"
          style={{ backgroundColor: 'var(--bg-surface)' }}
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
              <Sparkles className="h-3.5 w-3.5" />
              Innings {sum.innings} Summary — {sum.battingTeam}
            </div>
            <span className="text-xs font-bold tabular-nums">
              {sum.totalRuns}/{sum.wickets} ({sum.overs} ov)
            </span>
          </div>
          <ul className="space-y-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {sum.highlights.map((h, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                <span style={{ color: 'var(--text-primary)' }}>{h}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}

      {/* Ball-by-Ball Stream */}
      <div className="space-y-2">
        {reversed.map((ball, idx) => {
          const isOverEnd = ball.legalBall && ball.ballInOver === 6;
          const overTag = `${ball.over - 1}.${ball.ballInOver}`;
          const pill = {
            seq: ball.seq,
            label: ball.wicket
              ? 'W'
              : ball.extraType === 'wide'
                ? 'Wd'
                : ball.extraType === 'no_ball'
                  ? 'Nb'
                  : ball.extraType === 'bye'
                    ? `${ball.extraRuns}B`
                    : ball.extraType === 'leg_bye'
                      ? `${ball.extraRuns}Lb`
                      : String(ball.runs),
            runs: ball.totalBallRuns,
            wicket: ball.wicket,
            extraType: ball.extraType,
            boundary: (ball.extraType === 'none' && (ball.runs === 4 || ball.runs === 6)
              ? ball.runs
              : 0) as 0 | 4 | 6,
          };

          // Compute runs in this over from balls matching same cycle/innings/over
          const overBalls = isOverEnd
            ? balls.filter(
                (b) =>
                  b.cycle === ball.cycle &&
                  b.innings === ball.innings &&
                  b.over === ball.over,
              )
            : [];
          const overRunsTotal = overBalls.reduce((acc, b) => acc + b.totalBallRuns, 0);
          const overWicketsTotal = overBalls.filter((b) => b.wicket).length;

          return (
            <div key={ball.seq} className="space-y-2">
              {isOverEnd && idx > 0 && (
                <div
                  className="flex items-center justify-between rounded-lg border px-3 py-1.5 text-xs font-semibold tabular-nums"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <span>END OF OVER {ball.over}</span>
                  <span>
                    {overRunsTotal} run{overRunsTotal !== 1 ? 's' : ''}
                    {overWicketsTotal > 0 ? ` · ${overWicketsTotal} wkt` : ''} ·{' '}
                    {ball.scoreboard.battingTeam} {ball.scoreboard.runs}/{ball.scoreboard.wickets}
                  </span>
                </div>
              )}

              <article
                className={`flex items-start gap-3 rounded-xl border p-3 transition ${
                  newestBallSeq === ball.seq ? 'border-emerald-500/45' : ''
                }`}
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: newestBallSeq === ball.seq ? undefined : 'var(--border-subtle)',
                }}
              >
                <div className="flex flex-col items-center gap-1 shrink-0 pt-0.5">
                  <span className="text-[11px] font-bold tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    {overTag}
                  </span>
                  <BallBadge pill={pill} size="md" isNew={newestBallSeq === ball.seq} />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold truncate">
                      {ball.bowler} to {ball.batter}
                    </span>
                    <span className="shrink-0 text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      #{ball.seq}
                    </span>
                  </div>
                  <p className="mt-1 text-sm leading-snug">{ball.commentary}</p>
                </div>
              </article>
            </div>
          );
        })}
      </div>
    </div>
  );
}
