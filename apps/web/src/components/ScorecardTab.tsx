import { useState } from 'react';
import { WifiOff } from 'lucide-react';
import type { MatchFacts } from '../types';

interface ScorecardTabProps {
  facts: MatchFacts | null;
  isOfflineSnapshot: boolean;
  cachedAt: string | null;
}

export function ScorecardTab({ facts, isOfflineSnapshot, cachedAt }: ScorecardTabProps) {
  const [selectedInnings, setSelectedInnings] = useState<number>(facts?.currentInnings ?? 1);

  if (!facts || facts.innings.length === 0) {
    return (
      <div
        className="rounded-xl border p-6 text-center text-sm"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
      >
        Scorecard will appear once the first ball is bowled.
      </div>
    );
  }

  const activeInn =
    facts.innings.find((i) => i.innings === selectedInnings) ??
    facts.innings[facts.innings.length - 1];

  return (
    <div className="space-y-3">
      {isOfflineSnapshot && (
        <div className="flex items-center justify-between rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs text-amber-300">
          <div className="flex items-center gap-2 font-medium">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>Offline Mode — Showing cached PWA scorecard snapshot</span>
          </div>
          {cachedAt && (
            <span className="tabular-nums opacity-80">
              {new Date(cachedAt).toLocaleTimeString()}
            </span>
          )}
        </div>
      )}

      {/* Innings Tabs */}
      {facts.innings.length > 1 && (
        <div className="flex gap-2">
          {facts.innings.map((inn) => {
            const active = inn.innings === activeInn.innings;
            return (
              <button
                key={inn.innings}
                type="button"
                onClick={() => setSelectedInnings(inn.innings)}
                className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold transition tabular-nums ${
                  active ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-400' : 'opacity-80'
                }`}
                style={!active ? { backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' } : undefined}
              >
                {inn.battingTeam} · {inn.runs}/{inn.wickets} ({inn.overs})
              </button>
            );
          })}
        </div>
      )}

      {/* Batting Table */}
      <section
        className="overflow-hidden rounded-xl border"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div
          className="flex items-center justify-between border-b px-3.5 py-2.5 text-xs font-bold uppercase tracking-wider"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <span>{activeInn.battingTeam} Batting</span>
          <span className="tabular-nums">
            {activeInn.runs}/{activeInn.wickets} ({activeInn.overs} ov · CRR {activeInn.runRate})
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className="border-b text-[11px]" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                <th className="py-2 pl-3.5 pr-2 font-semibold">Batter</th>
                <th className="px-2 py-2 text-right font-semibold">R</th>
                <th className="px-2 py-2 text-right font-semibold">B</th>
                <th className="px-2 py-2 text-right font-semibold">4s</th>
                <th className="px-2 py-2 text-right font-semibold">6s</th>
                <th className="py-2 pl-2 pr-3.5 text-right font-semibold">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {activeInn.battingCard.map((b) => (
                <tr key={b.name} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-subtle)' }}>
                  <td className="py-2 pl-3.5 pr-2">
                    <div className="font-semibold">
                      {b.name}
                      {!b.out && <span className="ml-1 text-emerald-400">*</span>}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {b.dismissal}
                    </div>
                  </td>
                  <td className="px-2 py-2 text-right font-bold">{b.runs}</td>
                  <td className="px-2 py-2 text-right" style={{ color: 'var(--text-secondary)' }}>{b.balls}</td>
                  <td className="px-2 py-2 text-right">{b.fours}</td>
                  <td className="px-2 py-2 text-right">{b.sixes}</td>
                  <td className="py-2 pl-2 pr-3.5 text-right" style={{ color: 'var(--text-secondary)' }}>{b.strikeRate}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t px-3.5 py-2 text-xs tabular-nums"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          <span style={{ color: 'var(--text-secondary)' }}>Extras</span>
          <span>
            <strong>{activeInn.extras.total}</strong>{' '}
            <span style={{ color: 'var(--text-secondary)' }}>
              (wd {activeInn.extras.wides}, nb {activeInn.extras.noBalls}, b {activeInn.extras.byes}, lb {activeInn.extras.legByes})
            </span>
          </span>
        </div>
      </section>

      {/* Fall of Wickets */}
      {activeInn.fallOfWickets.length > 0 && (
        <section
          className="rounded-xl border p-3.5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
            Fall of Wickets
          </h3>
          <div className="flex flex-wrap gap-1.5 text-xs tabular-nums">
            {activeInn.fallOfWickets.map((f) => (
              <span
                key={f.wicketNumber}
                className="rounded-md border px-2 py-1"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <strong>{f.wicketNumber}-{f.score}</strong> ({f.batter}, {f.overs})
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Bowling Table */}
      <section
        className="overflow-hidden rounded-xl border"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div
          className="border-b px-3.5 py-2.5 text-xs font-bold uppercase tracking-wider"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {activeInn.bowlingTeam} Bowling
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className="border-b text-[11px]" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                <th className="py-2 pl-3.5 pr-2 font-semibold">Bowler</th>
                <th className="px-2 py-2 text-right font-semibold">O</th>
                <th className="px-2 py-2 text-right font-semibold">M</th>
                <th className="px-2 py-2 text-right font-semibold">R</th>
                <th className="px-2 py-2 text-right font-semibold">W</th>
                <th className="py-2 pl-2 pr-3.5 text-right font-semibold">Econ</th>
              </tr>
            </thead>
            <tbody>
              {activeInn.bowlingCard.map((bw) => (
                <tr key={bw.name} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-subtle)' }}>
                  <td className="py-2 pl-3.5 pr-2 font-semibold">{bw.name}</td>
                  <td className="px-2 py-2 text-right">{bw.overs}</td>
                  <td className="px-2 py-2 text-right" style={{ color: 'var(--text-secondary)' }}>{bw.maidens}</td>
                  <td className="px-2 py-2 text-right">{bw.runs}</td>
                  <td className="px-2 py-2 text-right font-bold text-emerald-400">{bw.wickets}</td>
                  <td className="py-2 pl-2 pr-3.5 text-right" style={{ color: 'var(--text-secondary)' }}>{bw.economy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
