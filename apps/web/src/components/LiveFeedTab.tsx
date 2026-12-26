import { memo, useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { BallEvent, InningsSummaryEvent } from '../types';
import { BallBadge } from './BallBadge';

interface LiveFeedTabProps {
  balls: BallEvent[];
  summaries: InningsSummaryEvent[];
  loading: boolean;
  newestBallSeq: number | null;
}

const INITIAL_FEED_LIMIT = 30;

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

export const LiveFeedTab = memo(function LiveFeedTab({ balls, summaries, loading, newestBallSeq }: LiveFeedTabProps) {
  const [showAllBalls, setShowAllBalls] = useState(false);

  const { reversed, overSummaryMap } = useMemo(() => {
    const rev = [...balls].reverse();
    const map = new Map<string, { runs: number; wickets: number }>();
    for (const b of balls) {
      const key = `${b.cycle}:${b.innings}:${b.over}`;
      const cur = map.get(key) ?? { runs: 0, wickets: 0 };
      cur.runs += b.totalBallRuns;
      if (b.wicket) cur.wickets += 1;
      map.set(key, cur);
    }
    return { reversed: rev, overSummaryMap: map };
  }, [balls]);

  if (loading && balls.length === 0) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-7 min-h-[520px]">
        <div className="min-h-[430px] halftone-flesh torn-card-mask opacity-80" />
        <div className="min-h-[430px] border border-white/15 bg-[#141212]" />
      </div>
    );
  }

  if (balls.length === 0) {
    return (
      <div
        className="border p-8 text-center text-sm min-h-[430px] flex items-center justify-center"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-secondary)',
        }}
      >
        Waiting for the first delivery...
      </div>
    );
  }

  const latestBall = reversed[0];
  const spotlightBall =
    reversed.find((b) => b.wicket || (b.extraType === 'none' && b.runs >= 4)) ?? latestBall;
  const overStamps = latestBall.scoreboard.thisOver;
  const visibleBalls = showAllBalls ? reversed : reversed.slice(0, INITIAL_FEED_LIMIT);

  const dismissedName = spotlightBall.dismissedBatter ?? spotlightBall.batter;
  const momentHeadline = spotlightBall.wicket
    ? spotlightBall.wicketType === 'run_out'
      ? `${dismissedName} RUN OUT — SHARP FIELDING`
      : `${dismissedName} OUT — ${spotlightBall.bowler} STRIKES`
    : spotlightBall.runs === 6
      ? `MAXIMUM! ${spotlightBall.batter} LAUNCHES IT DEEP`
      : spotlightBall.runs === 4
        ? `CRACKING FOUR! ${spotlightBall.batter} FINDS THE ROPE`
        : `${spotlightBall.bowler} TO ${spotlightBall.batter}`;

  const momentOverTag = `${Math.max(0, spotlightBall.over - 1)}.${spotlightBall.ballInOver}`;
  const momentBadge = spotlightBall.wicket
    ? `${momentOverTag} WICKET`
    : spotlightBall.runs >= 4
      ? `${momentOverTag} BOUNDARY`
      : `${momentOverTag} LIVE`;

  const posterWatermark = spotlightBall.wicket
    ? spotlightBall.wicketType === 'run_out'
      ? 'RUN OUT!'
      : 'TIMBER!'
    : spotlightBall.runs === 6
      ? 'MAXIMUM'
      : spotlightBall.runs === 4
        ? 'FOUR!'
        : '142 KPH';

  return (
    <div className="space-y-6">
      {summaries.map((sum) => (
        <section
          key={`${sum.cycle}-${sum.innings}`}
          className="bone-paper torn-card-mask p-5 sm:p-6 shadow-xl border-l-4 border-[#f25f36]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#1a1a1a]/20 pb-2.5 mb-3">
            <div className="flex items-center gap-2 font-fb-manic text-xs sm:text-sm text-[#f25f36]">
              <Sparkles className="h-4 w-4 shrink-0" />
              INNINGS {sum.innings} AI SUMMARY — {sum.battingTeam}
            </div>
            <span className="px-2.5 py-0.5 bg-[#1a1a1a] text-[#faeed9] font-fb-stamp text-xs tabular-nums">
              {sum.totalRuns}/{sum.wickets} ({sum.overs} OV)
            </span>
          </div>
          <ul className="space-y-1.5 text-xs sm:text-sm font-semibold text-[#1a1a1a]">
            {sum.highlights.map((h, idx) => (
              <li key={idx} className="flex items-start gap-2.5">
                <span className="mt-1.5 h-2 w-2 shrink-0 bg-[#f25f36]" />
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-7 lg:gap-9 items-start">
        <article className="halftone-flesh torn-card-mask p-5 sm:p-7 flex flex-col justify-between text-[#1a1a1a] shadow-xl">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b-2 border-[#1a1a1a]/30">
              <span className="font-fb-manic text-xs text-[#1a1a1a]">
                ISSUE {String(latestBall.innings).padStart(2, '0')} // BALL-BY-BALL ZINE
              </span>
              <span className="px-2.5 py-0.5 bg-[#1a1a1a] text-[#faeed9] font-fb-stamp text-xs tabular-nums">
                OVER {String(latestBall.over).padStart(2, '0')} LIVE
              </span>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Current over stamps">
              {overStamps.length === 0 ? (
                <span className="text-xs font-fb-manic text-[#1a1a1a]/75">NEW OVER STARTING...</span>
              ) : (
                overStamps.map((pill) => {
                  const isBig = pill.boundary === 4 || pill.boundary === 6 || pill.wicket;
                  const isFresh = newestBallSeq === pill.seq;
                  return (
                    <span
                      key={pill.seq}
                      className={`inline-flex items-center justify-center w-9 h-9 font-fb-display text-sm tabular-nums border-2 border-[#1a1a1a] ${
                        pill.wicket
                          ? 'bg-[#1a1a1a] text-[#f25f36]'
                          : isBig
                            ? 'bg-[#faeed9] text-[#1a1a1a]'
                            : 'bg-transparent text-[#1a1a1a]'
                      } ${isFresh ? 'animate-ball-pop' : ''}`}
                    >
                      {pill.label}
                    </span>
                  );
                })
              )}
            </div>

            <div className="mt-5 space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
              {visibleBalls.map((ball, idx) => {
                const isOverEnd = ball.legalBall && ball.ballInOver === 6;
                const overTag = `${ball.over - 1}.${ball.ballInOver}`;
                const pill = buildBallPill(ball);
                const overStat = isOverEnd
                  ? overSummaryMap.get(`${ball.cycle}:${ball.innings}:${ball.over}`)
                  : undefined;
                const overRunsTotal = overStat?.runs ?? 0;
                const overWicketsTotal = overStat?.wickets ?? 0;
                const isFresh = newestBallSeq === ball.seq;

                return (
                  <div key={ball.seq} className="space-y-2">
                    {isOverEnd && idx > 0 && (
                      <div className="bg-[#1a1a1a] text-[#faeed9] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-fb-stamp tracking-wider tabular-nums">
                        <span>END OF OVER {ball.over}</span>
                        <span className="text-[#f25f36]">
                          {overRunsTotal} RUN{overRunsTotal !== 1 ? 'S' : ''}
                          {overWicketsTotal > 0 ? ` · ${overWicketsTotal} WKT` : ''} ·{' '}
                          {ball.scoreboard.battingTeam} {ball.scoreboard.runs}/
                          {ball.scoreboard.wickets}
                        </span>
                      </div>
                    )}

                    <div
                      className={`ball-card-vis p-3 bg-[#faeed9] text-[#1a1a1a] border-l-4 border-[#1a1a1a] flex items-start gap-3 ${
                        isFresh ? 'ring-2 ring-[#1a1a1a]' : ''
                      }`}
                    >
                      <div className="flex flex-col items-center gap-1 shrink-0">
                        <span className="px-1.5 py-0.5 bg-[#1a1a1a] text-[#faeed9] font-fb-stamp text-[10px] tabular-nums">
                          #{String(ball.seq).padStart(3, '0')}
                        </span>
                        <BallBadge pill={pill} size="sm" isNew={isFresh} />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 text-[11px] font-fb-manic text-[#1a1a1a]/75">
                          <span className="truncate">
                            OV {overTag} · {ball.bowler} → {ball.batter}
                          </span>
                        </div>
                        <p className="mt-1 text-xs sm:text-sm font-semibold leading-snug text-[#1a1a1a]">
                          {ball.commentary}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}

              {!showAllBalls && reversed.length > INITIAL_FEED_LIMIT && (
                <button
                  type="button"
                  onClick={() => setShowAllBalls(true)}
                  className="w-full bg-[#1a1a1a] text-[#faeed9] py-2 font-fb-stamp text-xs tracking-wider hover:opacity-90 cursor-pointer"
                >
                  SHOW ALL {reversed.length} BALLS
                </button>
              )}
            </div>
          </div>

          <div className="mt-5 pt-3 border-t-2 border-[#1a1a1a]/30 flex flex-wrap items-center justify-between gap-2">
            <span className="font-fb-manic text-[11px] text-[#1a1a1a]/85">
              LIVE BALL-BY-BALL COMMENTARY
            </span>
            <span className="font-fb-stamp text-xs text-[#1a1a1a] border-b-2 border-[#1a1a1a]">
              {reversed.length} BALLS THIS MATCH
            </span>
          </div>
        </article>

        <article className="notch-reveal-card relative lg:sticky lg:top-24 min-h-[380px] sm:min-h-[430px] bg-[#141212] border border-white/15 overflow-hidden flex flex-col justify-between">
          <div className="absolute inset-0 pointer-events-none">
            <svg
              viewBox="0 0 700 500"
              className="w-full h-full object-cover"
              preserveAspectRatio="xMidYMid slice"
              aria-hidden="true"
            >
              <rect width="700" height="500" fill="#141110" />
              <circle cx="480" cy="175" r="145" fill="#f25f36" opacity="0.22" />
              <circle
                cx="480"
                cy="175"
                r="95"
                fill="none"
                stroke="#f25f36"
                strokeWidth="2"
                strokeDasharray="6 6"
              />
              <g stroke="#faeed9" strokeWidth="8" strokeLinecap="round">
                <line x1="365" y1="360" x2="365" y2="210" />
                <line x1="400" y1="360" x2="425" y2="200" stroke="#f25f36" />
                <line x1="435" y1="360" x2="442" y2="225" />
              </g>
              <path
                d="M 80 120 Q 250 175 415 265"
                stroke="#f25f36"
                strokeWidth="4"
                strokeDasharray="10 6"
                fill="none"
              />
              <circle cx="415" cy="265" r="18" fill="#f25f36" />
              <path d="M405 256 Q415 265 424 274" stroke="#1a1a1a" strokeWidth="3" fill="none" />
              <text
                x="44"
                y="88"
                fill="#faeed9"
                opacity="0.18"
                fontFamily="Arial Black, Impact, sans-serif"
                fontSize="66"
                fontWeight="900"
              >
                {posterWatermark}
              </text>
            </svg>
          </div>

          <div className="relative z-10 p-5 flex items-center justify-between gap-2">
            <span className="px-2.5 py-1 bg-[#1a1a1a]/90 border border-[#f25f36]/60 font-fb-manic text-[11px] text-[#faeed9]">
              KEY MOMENT
            </span>
            <span className="px-2.5 py-1 bg-[#f25f36] text-[#1a1a1a] font-fb-stamp text-xs tabular-nums">
              {momentBadge}
            </span>
          </div>

          <div className="notch-panel relative z-10 bg-[#0b0a0a]/95 max-w-[92%] p-5 sm:p-6 pt-7 border-t-2 border-r-2 border-[#f25f36]/55">
            <h3 className="font-fb-display text-xl sm:text-3xl text-[#f25f36] rough-edges">
              {momentHeadline}
            </h3>
            <p className="mt-2 font-fb-stamp text-xs sm:text-sm text-[#f25f36] tracking-wider">
              {spotlightBall.wicket && spotlightBall.wicketType === 'run_out'
                ? `DIRECT HIT RUN OUT • BATTER - ${(spotlightBall.dismissedBatter ?? spotlightBall.batter).toUpperCase()}`
                : `BOWLER - ${spotlightBall.bowler.toUpperCase()} • BATTER - ${spotlightBall.batter.toUpperCase()}`}
            </p>
            <p className="mt-1.5 text-xs sm:text-sm text-[#faeed9]/85 leading-relaxed">
              {spotlightBall.commentary}
            </p>
          </div>
        </article>
      </div>
    </div>
  );
});
