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
        className="border p-6 text-center text-sm"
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
    <div className="space-y-3.5">
      {isOfflineSnapshot && (
        <div className="bone-paper flex flex-wrap items-center justify-between gap-2 border-l-4 border-[#f25f36] px-3.5 py-2.5 text-xs font-bold text-[#1a1a1a]">
          <div className="flex items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0 text-[#f25f36]" />
            <span>Offline Mode — Showing cached PWA scorecard snapshot</span>
          </div>
          {cachedAt && (
            <span className="font-fb-mono tabular-nums opacity-75">
              {new Date(cachedAt).toLocaleTimeString()}
            </span>
          )}
        </div>
      )}

      {/* Innings Tabs */}
      {facts.innings.length > 1 && (
        <div className="grid grid-cols-2 gap-2">
          {facts.innings.map((inn) => {
            const active = inn.innings === activeInn.innings;
            return (
              <button
                key={inn.innings}
                type="button"
                onClick={() => setSelectedInnings(inn.innings)}
                className={`fb-btn border px-3 py-2.5 text-xs font-bold uppercase tracking-wide tabular-nums ${
                  active ? 'border-[#f25f36] bg-[#f25f36] text-[#1a1a1a]' : 'opacity-80 hover:opacity-100'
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
        className="overflow-hidden border"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 text-xs font-bold uppercase tracking-wider"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <span className="font-fb-stamp text-sm tracking-[0.12em]">
            {activeInn.battingTeam} Batting
          </span>
          <span className="font-fb-mono tabular-nums text-[#f25f36]">
            {activeInn.runs}/{activeInn.wickets} ({activeInn.overs} ov · CRR {activeInn.runRate})
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr
                className="border-b text-[11px] uppercase tracking-wider"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                <th className="py-2 pl-4 pr-2 font-semibold">Batter</th>
                <th className="px-2 py-2 text-right font-semibold">R</th>
                <th className="px-2 py-2 text-right font-semibold">B</th>
                <th className="px-2 py-2 text-right font-semibold">4s</th>
                <th className="px-2 py-2 text-right font-semibold">6s</th>
                <th className="py-2 pl-2 pr-4 text-right font-semibold">SR</th>
              </tr>
            </thead>
            <tbody>
              {activeInn.battingCard.map((b) => (
                <tr
                  key={b.name}
                  className="border-b last:border-b-0"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <td className="py-2.5 pl-4 pr-2">
                    <div className="font-bold">
                      {b.name}
                      {!b.out && <span className="ml-1 text-[#f25f36]">*</span>}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {b.dismissal}
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-right font-fb-display">{b.runs}</td>
                  <td className="px-2 py-2.5 text-right font-fb-mono" style={{ color: 'var(--text-secondary)' }}>
                    {b.balls}
                  </td>
                  <td className="px-2 py-2.5 text-right font-fb-mono">{b.fours}</td>
                  <td className="px-2 py-2.5 text-right font-fb-mono">{b.sixes}</td>
                  <td className="py-2.5 pl-2 pr-4 text-right font-fb-mono" style={{ color: 'var(--text-secondary)' }}>
                    {b.strikeRate}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-xs tabular-nums"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          <span className="font-fb-stamp uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
            Extras
          </span>
          <span className="font-fb-mono">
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
          className="border p-4"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <h3
            className="mb-2.5 font-fb-stamp text-xs font-bold uppercase tracking-[0.16em]"
            style={{ color: 'var(--text-secondary)' }}
          >
            Fall of Wickets
          </h3>
          <div className="flex flex-wrap gap-1.5 text-xs tabular-nums font-fb-mono">
            {activeInn.fallOfWickets.map((f) => (
              <span
                key={f.wicketNumber}
                className="border px-2.5 py-1"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <strong className="text-[#f25f36]">
                  {f.wicketNumber}-{f.score}
                </strong>{' '}
                ({f.batter}, {f.overs})
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Bowling Table */}
      <section
        className="overflow-hidden border"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div
          className="border-b px-4 py-3 font-fb-stamp text-sm font-bold uppercase tracking-[0.12em]"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {activeInn.bowlingTeam} Bowling
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr
                className="border-b text-[11px] uppercase tracking-wider"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                <th className="py-2 pl-4 pr-2 font-semibold">Bowler</th>
                <th className="px-2 py-2 text-right font-semibold">O</th>
                <th className="px-2 py-2 text-right font-semibold">M</th>
                <th className="px-2 py-2 text-right font-semibold">R</th>
                <th className="px-2 py-2 text-right font-semibold">W</th>
                <th className="py-2 pl-2 pr-4 text-right font-semibold">Econ</th>
              </tr>
            </thead>
            <tbody>
              {activeInn.bowlingCard.map((bw) => (
                <tr
                  key={bw.name}
                  className="border-b last:border-b-0"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <td className="py-2.5 pl-4 pr-2 font-bold">{bw.name}</td>
                  <td className="px-2 py-2.5 text-right font-fb-mono">{bw.overs}</td>
                  <td className="px-2 py-2.5 text-right font-fb-mono" style={{ color: 'var(--text-secondary)' }}>
                    {bw.maidens}
                  </td>
                  <td className="px-2 py-2.5 text-right font-fb-mono">{bw.runs}</td>
                  <td className="px-2 py-2.5 text-right font-fb-display text-[#f25f36]">{bw.wickets}</td>
                  <td className="py-2.5 pl-2 pr-4 text-right font-fb-mono" style={{ color: 'var(--text-secondary)' }}>
                    {bw.economy}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
