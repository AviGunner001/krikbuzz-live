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
      {/* Bone-Paper Next-Over Challenge Card */}
      <section className="bone-paper border-2 border-[#1a1a1a] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#1a1a1a]/20 pb-3">
          <div>
            <p className="font-fb-stamp text-[11px] font-bold uppercase tracking-[0.18em] text-[#f25f36]">
              FAN WAGER DESK
            </p>
            <h2 className="font-fb-display text-lg uppercase leading-tight text-[#1a1a1a]">
              Next-Over Runs Challenge
            </h2>
            <p className="mt-0.5 text-xs text-[#1a1a1a]/75">
              Exact match: +10 pts · Adjacent bucket: +3 pts · Opposite: 0 pts
            </p>
          </div>

          {isPredictable ? (
            <span className="inline-flex items-center gap-1.5 bg-[#f25f36] px-2.5 py-1 font-fb-stamp text-xs font-bold uppercase tracking-wider text-[#1a1a1a] tabular-nums">
              Over {openOver} Open — Predict Runs
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 border border-[#1a1a1a]/40 bg-[#1a1a1a]/10 px-2.5 py-1 font-fb-stamp text-xs font-bold uppercase tracking-wider text-[#1a1a1a]">
              <Lock className="h-3 w-3" />
              Innings Window Closed
            </span>
          )}
        </div>

        {error && (
          <div className="mt-3 border-l-4 border-rose-700 bg-rose-600/15 px-3 py-2 text-xs font-bold text-rose-900">
            {error}
          </div>
        )}

        {existingForOpen ? (
          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-2 border-[#1a1a1a] bg-[#f25f36]/15 px-3.5 py-3 text-xs text-[#1a1a1a]">
            <div className="flex items-center gap-2 font-bold">
              <CheckCircle2 className="h-4 w-4 text-[#f25f36]" />
              <span>
                Locked for Innings {existingForOpen.innings}, Over {existingForOpen.over}:{' '}
                <strong className="font-fb-display uppercase tabular-nums">
                  {existingForOpen.bucket} runs
                </strong>
              </span>
            </div>
            <span className="font-fb-mono text-[11px] opacity-75">Resolves at end of over</span>
          </div>
        ) : (
          <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {BUCKETS.map((b) => {
              const isChosen = selectedBucket === b.value && submitting;
              return (
                <button
                  key={b.value}
                  type="button"
                  disabled={!isPredictable || submitting}
                  onClick={() => void handleBucketActivate(b.value)}
                  onKeyDown={(e) => handleKeyDown(e, b.value)}
                  className={`fb-btn flex flex-col items-center justify-center border-2 px-3 py-3.5 text-center focus:outline-none focus:ring-2 focus:ring-[#f25f36] disabled:opacity-45 ${
                    isChosen
                      ? 'border-[#1a1a1a] bg-[#f25f36] text-[#1a1a1a]'
                      : 'border-[#1a1a1a]/30 bg-white/45 text-[#1a1a1a] hover:border-[#f25f36] hover:bg-[#f25f36]/15'
                  }`}
                >
                  <span className="font-fb-display text-base uppercase tabular-nums">{b.label}</span>
                  <span className="mt-0.5 text-[11px] font-medium opacity-75">{b.hint}</span>
                </button>
              );
            })}
          </div>
        )}

        {!user && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border border-[#1a1a1a]/25 bg-white/35 px-3 py-2 text-xs text-[#1a1a1a]">
            <span>Sign in to lock predictions and join the leaderboard.</span>
            <button
              type="button"
              onClick={onOpenAuth}
              className="fb-underline-cta font-fb-stamp text-xs font-bold uppercase tracking-wider text-[#1a1a1a]"
            >
              Sign In
            </button>
          </div>
        )}
      </section>

      {/* Past Prediction Results */}
      {predictions.length > 0 && (
        <section
          className="border p-4"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <h3
            className="mb-2.5 flex items-center gap-1.5 font-fb-stamp text-xs font-bold uppercase tracking-[0.16em]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Award className="h-3.5 w-3.5 text-[#f25f36]" />
            Your Predictions
          </h3>
          <div className="space-y-1.5 text-xs tabular-nums">
            {predictions.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between border px-3 py-2"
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

      {/* Live Leaderboard */}
      <section
        className="overflow-hidden border"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3 text-xs font-bold uppercase tracking-wider"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <span className="flex items-center gap-1.5 font-fb-stamp text-sm tracking-[0.12em]">
            <Trophy className="h-4 w-4 text-[#f25f36]" />
            Live Prediction Leaderboard
          </span>
          <span className="font-fb-mono tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            {leaderboard.length} fan{leaderboard.length !== 1 ? 's' : ''}
          </span>
        </div>

        {leaderboard.length === 0 ? (
          <div className="p-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
            No predictions scored yet. Pick the next over to claim #1!
          </div>
        ) : (
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr
                className="border-b text-[11px] uppercase tracking-wider"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                <th className="py-2.5 pl-4 pr-2 font-semibold">#</th>
                <th className="px-2 py-2.5 font-semibold">Fan</th>
                <th className="px-2 py-2.5 text-right font-semibold">Exact</th>
                <th className="px-2 py-2.5 text-right font-semibold">Near</th>
                <th className="px-2 py-2.5 text-right font-semibold">Acc</th>
                <th className="py-2.5 pl-2 pr-4 text-right font-semibold">Pts</th>
              </tr>
            </thead>
            <tbody>
              {leaderboard.map((row, idx) => (
                <tr
                  key={row.userId}
                  className={`border-b last:border-b-0 ${
                    user?.id === row.userId ? 'bg-[#f25f36]/12' : ''
                  }`}
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <td className="py-2.5 pl-4 pr-2">
                    <span className="inline-flex h-5 w-5 items-center justify-center bg-[#f25f36] font-fb-mono text-[11px] font-bold text-[#1a1a1a]">
                      {idx + 1}
                    </span>
                  </td>
                  <td className="px-2 py-2.5 font-bold truncate max-w-[140px]">
                    {row.name}
                    {user?.id === row.userId && (
                      <span className="ml-1.5 text-[10px] font-bold uppercase text-[#f25f36]">
                        (You)
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-2.5 text-right font-fb-mono">{row.exactHits}</td>
                  <td className="px-2 py-2.5 text-right font-fb-mono">{row.nearHits}</td>
                  <td
                    className="px-2 py-2.5 text-right font-fb-mono"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {row.accuracy}%
                  </td>
                  <td className="py-2.5 pl-2 pr-4 text-right font-fb-display text-sm text-[#f25f36]">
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
