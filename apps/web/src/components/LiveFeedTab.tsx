import { Sparkles } from 'lucide-react';
import type { BallEvent, InningsSummaryEvent } from '../types';
import { BallBadge } from './BallBadge';

interface LiveFeedTabProps {
  balls: BallEvent[];
  summaries: InningsSummaryEvent[];
  loading: boolean;
  newestBallSeq: number | null;
}

function buildBallPill(ball: BallEvent) {
  return {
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
}

export function LiveFeedTab({ balls, summaries, loading, newestBallSeq }: LiveFeedTabProps) {
  if (loading && balls.length === 0) {
    return (
      <div className="space-y-2.5">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-16 border animate-pulse"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          />
        ))}
      </div>
    );
  }

  if (balls.length === 0) {
    return (
      <div
        className="border p-6 text-center text-sm"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
      >
        Waiting for the first delivery...
      </div>
    );
  }

  // Newest on top
  const reversed = [...balls].reverse();
  const spotlightBall =
    reversed.find((b) => b.wicket || (b.extraType === 'none' && b.runs >= 4)) ?? reversed[0];
  const spotlightOverTag = `${spotlightBall.over - 1}.${spotlightBall.ballInOver}`;

  return (
    <div className="space-y-4">
      {/* AI Innings Summaries (G2) — Torn Halftone Flesh Zine Card */}
      {summaries.map((sum) => (
        <section
          key={`${sum.cycle}-${sum.innings}`}
          className="torn-card-edge halftone-flesh p-4 sm:p-5 shadow-lg"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1a1a1a]/25 pb-2 mb-2.5">
            <div className="flex items-center gap-1.5 font-fb-stamp text-xs font-bold uppercase tracking-[0.16em] text-[#1a1a1a]">
              <Sparkles className="h-3.5 w-3.5" />
              Innings {sum.innings} AI Reel — {sum.battingTeam}
            </div>
            <span className="font-fb-display text-sm text-[#1a1a1a] tabular-nums">
              {sum.totalRuns}/{sum.wickets} ({sum.overs} ov)
            </span>
          </div>
          <ul className="space-y-1.5 text-xs font-medium leading-relaxed text-[#1a1a1a]">
            {sum.highlights.map((h, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 bg-[#1a1a1a]" />
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {/* Featured Key Moment Frame (Torn Bottom-Left Bone Notch Reveal) */}
      <article
        className="notch-reveal-card relative border p-4 pb-10 sm:p-5 sm:pb-12"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="font-fb-stamp text-[11px] font-bold uppercase tracking-[0.2em] text-[#f25f36]">
            {spotlightBall.wicket
              ? 'TURNING POINT / WICKET FALLS'
              : spotlightBall.runs >= 4
                ? 'BOUNDARY FRAME / MOMENTUM'
                : 'LATEST DELIVERY ON WIRE'}
          </span>
          <span className="font-fb-mono text-[11px] font-bold tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            SEQ #{spotlightBall.seq} · OV {spotlightOverTag}
          </span>
        </div>

        <div className="flex items-start gap-3">
          <BallBadge
            pill={buildBallPill(spotlightBall)}
            size="md"
            isNew={newestBallSeq === spotlightBall.seq}
          />
          <p className="text-sm font-medium leading-snug">{spotlightBall.commentary}</p>
        </div>

        <div className="notch-tag torn-top-edge bone-paper absolute bottom-0 left-0 border-t border-r border-[#1a1a1a] px-3.5 py-2">
          <div className="font-fb-display text-xs uppercase tracking-tight text-[#1a1a1a]">
            {spotlightBall.bowler} <span className="text-[#f25f36]">→</span> {spotlightBall.batter}
          </div>
        </div>
      </article>

      {/* Ball-by-Ball Wire Stream */}
      <div className="space-y-2">
        {reversed.map((ball, idx) => {
          const isOverEnd = ball.legalBall && ball.ballInOver === 6;
          const overTag = `${ball.over - 1}.${ball.ballInOver}`;
          const pill = buildBallPill(ball);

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
          const isFresh = newestBallSeq === ball.seq;

          return (
            <div key={ball.seq} className="space-y-2">
              {isOverEnd && idx > 0 && (
                <div className="bone-paper flex flex-wrap items-center justify-between gap-2 border-l-4 border-[#f25f36] px-3.5 py-2 text-xs font-bold uppercase tracking-wide tabular-nums">
                  <span>END OF OVER {ball.over}</span>
                  <span>
                    {overRunsTotal} run{overRunsTotal !== 1 ? 's' : ''}
                    {overWicketsTotal > 0 ? ` · ${overWicketsTotal} wkt` : ''} ·{' '}
                    {ball.scoreboard.battingTeam} {ball.scoreboard.runs}/{ball.scoreboard.wickets}
                  </span>
                </div>
              )}

              <article
                className={`flex items-start gap-3 border p-3 transition-all duration-300 ${
                  isFresh ? 'border-[#f25f36] border-l-4' : ''
                }`}
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: isFresh ? undefined : 'var(--border-subtle)',
                }}
              >
                <div className="flex flex-col items-center gap-1 shrink-0 pt-0.5">
                  <span
                    className="font-fb-mono text-[11px] font-bold tabular-nums"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {overTag}
                  </span>
                  <BallBadge pill={pill} size="md" isNew={isFresh} />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold truncate">
                      {ball.bowler} <span className="text-[#f25f36]">to</span> {ball.batter}
                    </span>
                    <span
                      className="shrink-0 font-fb-mono text-[11px] tabular-nums"
                      style={{ color: 'var(--text-secondary)' }}
                    >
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
