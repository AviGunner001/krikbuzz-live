import { useState, type KeyboardEvent } from 'react';
import { Award, CheckCircle2, Lock, Trophy } from 'lucide-react';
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

const BUCKETS: { value: PredictionBucket; label: string; hint: string }[] = [
  { value: '0-5', label: '0–5 Runs', hint: 'Tight over / wicket' },
  { value: '6-10', label: '6–10 Runs', hint: 'Balanced scoring' },
  { value: '11+', label: '11+ Runs', hint: 'Big over / boundaries' },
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

  // Prefer server-computed openPredictionOver; fallback checks whether an over is mid-progress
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
    <div className="space-y-4">
      {/* Prediction Card */}
      <section
        className="rounded-xl border p-4"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold">Next-Over Runs Challenge</h2>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Exact match: +10 pts · Adjacent bucket: +3 pts · Opposite: 0 pts
            </p>
          </div>

          {isPredictable ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-400 tabular-nums">
              Over {openOver} Open — Predict Runs
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-500/40 bg-slate-500/15 px-2.5 py-1 text-xs font-semibold text-slate-300">
              <Lock className="h-3 w-3" />
              Innings Window Closed
            </span>
          )}
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        )}

        {existingForOpen ? (
          <div className="mt-3 flex items-center justify-between rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-3 text-xs">
            <div className="flex items-center gap-2 font-semibold text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              <span>
                Locked for Innings {existingForOpen.innings}, Over {existingForOpen.over}:{' '}
                <strong className="tabular-nums">{existingForOpen.bucket} runs</strong>
              </span>
            </div>
            <span style={{ color: 'var(--text-secondary)' }}>Resolves at end of over</span>
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-3 gap-2">
            {BUCKETS.map((b) => {
              const isChosen = selectedBucket === b.value && submitting;
              return (
                <button
                  key={b.value}
                  type="button"
                  disabled={!isPredictable || submitting}
                  onClick={() => void handleBucketActivate(b.value)}
                  onKeyDown={(e) => handleKeyDown(e, b.value)}
                  className={`flex flex-col items-center justify-center rounded-xl border px-2 py-3 text-center transition focus:outline-none focus:ring-2 focus:ring-emerald-400 disabled:opacity-45 ${
                    isChosen
                      ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                      : 'hover:border-emerald-500/50'
                  }`}
                  style={
                    !isChosen
                      ? { backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }
                      : undefined
                  }
                >
                  <span className="text-sm font-bold tabular-nums">{b.label}</span>
                  <span className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {b.hint}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {!user && (
          <div className="mt-3 flex items-center justify-between rounded-lg border px-3 py-2 text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Sign in to lock predictions and join the leaderboard.</span>
            <button
              type="button"
              onClick={onOpenAuth}
              className="font-semibold text-emerald-400 hover:underline"
            >
              Sign In
            </button>
          </div>
        )}
      </section>

      {/* Past Prediction Results */}
      {predictions.length > 0 && (
        <section
          className="rounded-xl border p-3.5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
            <Award className="h-3.5 w-3.5 text-emerald-400" />
            Your Predictions
          </h3>
          <div className="space-y-1.5 text-xs tabular-nums">
            {predictions.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-lg border px-3 py-2"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <span>
                  Inn {p.innings} · Over {p.over} · Pick: <strong>{p.bucket}</strong>
                </span>
                {p.resolved ? (
                  <span
                    className={`rounded-md px-2 py-0.5 font-bold ${
                      p.outcome === 'exact'
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : p.outcome === 'adjacent'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-slate-500/20 text-slate-400'
                    }`}
                  >
                    Actual {p.actualRuns} · +{p.points} pts
                  </span>
                ) : (
                  <span style={{ color: 'var(--text-secondary)' }}>Pending</span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Live Leaderboard */}
      <section
        className="overflow-hidden rounded-xl border"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div
          className="flex items-center justify-between border-b px-3.5 py-2.5 text-xs font-bold uppercase tracking-wider"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <span className="flex items-center gap-1.5">
            <Trophy className="h-3.5 w-3.5 text-amber-400" />
            Live Prediction Leaderboard
          </span>
          <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            {leaderboard.length} fan{leaderboard.length !== 1 ? 's' : ''}
          </span>
        </div>

        {leaderboard.length === 0 ? (
          <div className="p-5 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
            No predictions scored yet. Pick the next over to claim #1!
          </div>
        ) : (
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className="border-b text-[11px]" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                <th className="py-2 pl-3.5 pr-2 font-semibold">#</th>
                <th className="px-2 py-2 font-semibold">Fan</th>
                <th className="px-2 py-2 text-right font-semibold">Exact</th>
                <th className="px-2 py-2 text-right font-semibold">Near</th>
                <th className="px-2 py-2 text-right font-semibold">Acc</th>
                <th className="py-2 pl-2 pr-3.5 text-right font-semibold">Pts</th>
              </tr>
            </thead>
            <tbody>
              {leaderboard.map((row, idx) => (
                <tr
                  key={row.userId}
                  className={`border-b last:border-b-0 ${
                    user?.id === row.userId ? 'bg-emerald-500/10' : ''
                  }`}
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <td className="py-2 pl-3.5 pr-2 font-bold">{idx + 1}</td>
                  <td className="px-2 py-2 font-semibold truncate max-w-[140px]">
                    {row.name}
                    {user?.id === row.userId && (
                      <span className="ml-1.5 text-[10px] text-emerald-400">(You)</span>
                    )}
                  </td>
                  <td className="px-2 py-2 text-right">{row.exactHits}</td>
                  <td className="px-2 py-2 text-right">{row.nearHits}</td>
                  <td className="px-2 py-2 text-right" style={{ color: 'var(--text-secondary)' }}>
                    {row.accuracy}%
                  </td>
                  <td className="py-2 pl-2 pr-3.5 text-right font-extrabold text-emerald-400">
                    {row.totalPoints}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
