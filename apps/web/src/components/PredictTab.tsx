import { useState, type KeyboardEvent } from 'react';
import { Award, CheckCircle2, Lock } from 'lucide-react';
import type {
  LeaderboardEntry,
  PredictionBucket,
  PredictionRecord,
  ScoreboardSnapshot,
  User,
} from '../types';

interface PredictTabProps {
  scoreboard: ScoreboardSnapshot | null;
  user: User | null;
  predictions: PredictionRecord[];
  leaderboard: LeaderboardEntry[];
  submitting: boolean;
  error: string | null;
  onSubmitPrediction: (innings: number, over: number, bucket: PredictionBucket) => Promise<void>;
  onOpenAuth: () => void;
}

const BUCKETS: { tag: string; value: PredictionBucket; num: string; hint: string }[] = [
  { tag: 'TIGHT', value: '0-5', num: '0–5', hint: 'Runs · Wicket / tight' },
  { tag: 'PAR', value: '6-10', num: '6–10', hint: 'Runs · Balanced scoring' },
  { tag: 'CARNAGE', value: '11+', num: '11+', hint: 'Runs · Big boundaries' },
];

export function PredictTab({
  scoreboard,
  user,
  predictions,
  leaderboard,
  submitting,
  error,
  onSubmitPrediction,
  onOpenAuth,
}: PredictTabProps) {
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket | null>(null);

  const currentInnings = scoreboard?.innings ?? 1;
  const completedOvers = scoreboard ? Math.floor(scoreboard.legalBalls / 6) : 0;
  const inProgressBalls = scoreboard ? scoreboard.legalBalls % 6 : 0;
  const maxOvers = scoreboard?.oversPerInnings ?? 5;

  const fallbackOpenOver = inProgressBalls > 0 ? completedOvers + 2 : completedOvers + 1;
  const openOver =
    scoreboard && scoreboard.openPredictionOver !== undefined
      ? scoreboard.openPredictionOver
      : scoreboard?.status === 'completed' || fallbackOpenOver > maxOvers
        ? null
        : fallbackOpenOver;
  const isPredictable = openOver !== null && scoreboard?.status !== 'completed';

  const existingForOpen =
    openOver !== null
      ? predictions.find((p) => p.innings === currentInnings && p.over === openOver)
      : undefined;

  const handleBucketActivate = async (bucket: PredictionBucket) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!isPredictable || openOver === null || existingForOpen || submitting) return;
    setSelectedBucket(bucket);
    await onSubmitPrediction(currentInnings, openOver, bucket);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, bucket: PredictionBucket) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      void handleBucketActivate(bucket);
    }
  };

  return (
    <div className="space-y-6">
      {/* Asymmetric 7/5 Split Matching Prototype */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-9 items-stretch">
        {/* 7 Cols: Bone-Paper Over Prediction Sheet */}
        <section className="lg:col-span-7 bone-paper torn-card-mask p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b-2 border-[#1a1a1a]/20">
              <span className="font-fb-manic text-xs text-[#f25f36]">
                M4 LOCK-ON-START PREDICTIONS
              </span>
              {isPredictable ? (
                <span className="px-2.5 py-1 bg-[#1a1a1a] text-[#faeed9] font-fb-stamp text-xs tabular-nums">
                  OPEN FOR OVER {String(openOver).padStart(2, '0')}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#1a1a1a]/15 text-[#1a1a1a] font-fb-stamp text-xs">
                  <Lock className="h-3 w-3" />
                  INNINGS WINDOW CLOSED
                </span>
              )}
            </div>

            <h2 className="mt-4 font-fb-display text-2xl sm:text-4xl text-[#1a1a1a]">
              CALL THE NEXT OVER RUNS.
            </h2>
            <p className="mt-2 text-xs sm:text-sm text-[#1a1a1a]/80 max-w-xl">
              Pick one runs bucket before the over begins. Locked automatically at first legal delivery:{' '}
              <strong>10 pts</strong> exact hit, <strong>3 pts</strong> adjacent bucket, one call per fan.
            </p>

            {error && (
              <div className="mt-4 border-l-4 border-rose-700 bg-rose-600/15 px-3.5 py-2.5 text-xs font-bold text-rose-900">
                {error}
              </div>
            )}

            {existingForOpen ? (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-2 border-[#1a1a1a] bg-[#f25f36] px-4 py-3.5 text-xs text-[#1a1a1a]">
                <div className="flex items-center gap-2 font-bold">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    LOCKED FOR INN {existingForOpen.innings}, OVER {existingForOpen.over}:{' '}
                    <strong className="font-fb-display text-sm tabular-nums">
                      {existingForOpen.bucket} RUNS
                    </strong>
                  </span>
                </div>
                <span className="font-fb-mono text-[11px]">RESOLVES AT END OF OVER</span>
              </div>
            ) : (
              <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
                {BUCKETS.map((b) => {
                  const isChosen = selectedBucket === b.value && submitting;
                  return (
                    <button
                      key={b.value}
                      type="button"
                      disabled={!isPredictable || submitting}
                      onClick={() => void handleBucketActivate(b.value)}
                      onKeyDown={(e) => handleKeyDown(e, b.value)}
                      className={`fb-btn border-2 border-[#1a1a1a] p-4 text-left focus:outline-none focus:ring-2 focus:ring-[#f25f36] disabled:opacity-45 cursor-pointer ${
                        isChosen ? 'bg-[#f25f36]' : 'hover:bg-[#f25f36]'
                      }`}
                    >
                      <span className="block font-fb-manic text-[11px] text-[#1a1a1a]/75">
                        {b.tag}
                      </span>
                      <span className="block font-fb-display text-2xl sm:text-3xl text-[#1a1a1a] mt-1 tabular-nums">
                        {b.num}
                      </span>
                      <span className="block text-xs font-semibold text-[#1a1a1a]/80 mt-1">
                        {b.hint}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="mt-4 px-3.5 py-2.5 border-l-4 border-[#f25f36] bg-[#1a1a1a] text-[#faeed9] text-xs font-fb-manic flex flex-wrap items-center justify-between gap-2">
              <span>
                {!user
                  ? 'SIGN IN TO LOCK YOUR OVER CALL & JOIN THE LEADERBOARD.'
                  : existingForOpen
                    ? `LOCKED "${existingForOpen.bucket}" FOR OVER ${existingForOpen.over} — SCORING AUTOMATIC ON OVER END.`
                    : isPredictable
                      ? `SELECT A BUCKET TO LOCK YOUR OVER ${String(openOver).padStart(2, '0')} CALL.`
                      : 'PREDICTIONS REOPEN BEFORE THE NEXT SCHEDULED OVER.'}
              </span>
              {!user && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="bg-[#f25f36] text-[#1a1a1a] px-2.5 py-1 font-fb-stamp text-xs cursor-pointer"
                >
                  SIGN IN →
                </button>
              )}
            </div>
          </div>

          <div className="mt-6 pt-3 border-t border-[#1a1a1a]/20 flex flex-wrap items-center justify-between gap-2 text-xs font-fb-manic text-[#1a1a1a]/75">
            <span>UNIQUE DB CONSTRAINT ENFORCED (409)</span>
            <span className="text-[#f25f36]">10 EXACT · 3 ADJACENT · 0 MISS</span>
          </div>
        </section>

        {/* 5 Cols: Dark Film Standings Leaderboard Card */}
        <section className="lg:col-span-5 border-2 border-[var(--border-subtle)] bg-[#121010] text-[#faeed9] p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-white/15">
              <h3 className="font-fb-display text-2xl sm:text-3xl text-[#f25f36] rough-edges">
                STANDINGS
              </h3>
              <span className="font-fb-manic text-xs text-[#faeed9]/75 tabular-nums">
                {leaderboard.length} FAN{leaderboard.length !== 1 ? 'S' : ''} · LIVE POINTS
              </span>
            </div>

            {leaderboard.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#faeed9]/70 font-fb-manic">
                NO PREDICTIONS SCORED YET. PICK THE NEXT OVER TO CLAIM #1.
              </div>
            ) : (
              <ol className="mt-4 divide-y divide-white/10 text-sm">
                {leaderboard.map((row, idx) => {
                  const isMe = user?.id === row.userId;
                  return (
                    <li
                      key={row.userId}
                      className={`py-3 flex items-center justify-between gap-2 ${
                        isMe ? 'bg-[#f25f36]/12 px-2 -mx-2' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-7 h-7 shrink-0 font-fb-display flex items-center justify-center text-sm ${
                            idx === 0
                              ? 'bg-[#f25f36] text-[#1a1a1a]'
                              : 'border border-[#faeed9]/40 text-[#faeed9]'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="font-bold text-[#faeed9] truncate">
                            {row.name}
                            {isMe && (
                              <span className="ml-1.5 text-[10px] font-fb-manic text-[#f25f36]">
                                (YOU)
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-[#faeed9]/65 tabular-nums">
                            {row.exactHits} exact • {row.nearHits} near • {row.accuracy}% acc
                          </p>
                        </div>
                      </div>
                      <span className="font-fb-display text-lg text-[#f25f36] tabular-nums shrink-0">
                        {row.totalPoints} PTS
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>

          <div className="mt-5 pt-3 border-t border-white/10">
            <span className="fb-underline-cta font-fb-stamp text-sm text-[#f25f36]">
              UPDATED AUTOMATICALLY AFTER OVER ENDS
            </span>
          </div>
        </section>
      </div>

      {/* Past Prediction History Ledger */}
      {predictions.length > 0 && (
        <section
          className="border p-5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <h3
            className="mb-3 flex items-center gap-2 font-fb-manic text-xs tracking-[0.16em]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Award className="h-4 w-4 text-[#f25f36]" />
            YOUR LOCKED PREDICTIONS
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs tabular-nums">
            {predictions.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between border px-3.5 py-2.5"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <span>
                  Inn {p.innings} · Over {p.over} · Pick:{' '}
                  <strong className="font-fb-mono">{p.bucket}</strong>
                </span>
                {p.resolved ? (
                  <span
                    className={`px-2 py-0.5 font-fb-mono font-bold ${
                      p.outcome === 'exact'
                        ? 'bg-[#f25f36] text-[#1a1a1a]'
                        : p.outcome === 'adjacent'
                          ? 'bg-[#faeed9] text-[#1a1a1a]'
                          : 'border border-[var(--border-subtle)] opacity-70'
                    }`}
                  >
                    Actual {p.actualRuns} · +{p.points} pts
                  </span>
                ) : (
                  <span className="font-fb-mono" style={{ color: 'var(--text-secondary)' }}>
                    Pending
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
