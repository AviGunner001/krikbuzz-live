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
        className="border p-8 text-center text-sm"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-secondary)',
        }}
      >
        Scorecard will appear once the first ball is bowled.
      </div>
    );
  }

  const activeInn =
    facts.innings.find((i) => i.innings === selectedInnings) ??
    facts.innings[facts.innings.length - 1];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-fb-display text-2xl sm:text-4xl text-[#f25f36] rough-edges">
          SCORECARD &amp; INNINGS REEL
        </h2>
        <span className="fb-underline-cta font-fb-stamp text-sm sm:text-base tabular-nums">
          {activeInn.battingTeam.toUpperCase()} INNINGS {activeInn.innings} • CRR {activeInn.runRate}
        </span>
      </div>

      {isOfflineSnapshot && (
        <div className="bone-paper flex flex-wrap items-center justify-between gap-2 border-l-4 border-[#f25f36] px-4 py-3 text-xs font-fb-manic text-[#1a1a1a]">
          <div className="flex items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0 text-[#f25f36]" />
            <span>OFFLINE MODE — SHOWING CACHED PWA SCORECARD SNAPSHOT</span>
          </div>
          {cachedAt && (
            <span className="font-fb-mono tabular-nums opacity-80">
              {new Date(cachedAt).toLocaleTimeString()}
            </span>
          )}
        </div>
      )}

      {facts.innings.length > 1 && (
        <div className="grid grid-cols-2 gap-2">
          {facts.innings.map((inn) => {
            const active = inn.innings === activeInn.innings;
            return (
              <button
                key={inn.innings}
                type="button"
                onClick={() => setSelectedInnings(inn.innings)}
                className={`fb-btn border-2 px-3 py-2.5 text-xs sm:text-sm font-fb-stamp tracking-wider tabular-nums cursor-pointer ${
                  active ? 'border-[#f25f36] bg-[#f25f36] text-[#1a1a1a]' : 'opacity-80 hover:opacity-100'
                }`}
                style={
                  !active
                    ? { backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }
                    : undefined
                }
              >
                {inn.battingTeam} · {inn.runs}/{inn.wickets} ({inn.overs} OV)
              </button>
            );
          })}
        </div>
      )}

      {/* Batting Table */}
      <section className="overflow-x-auto border-2 border-[var(--border-subtle)] bg-[#121010] text-[#faeed9]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 px-4 py-3 text-xs">
          <span className="font-fb-stamp text-sm text-[#f25f36] tracking-[0.14em]">
            {activeInn.battingTeam.toUpperCase()} BATTING
          </span>
          <span className="font-fb-mono tabular-nums">
            {activeInn.runs}/{activeInn.wickets} ({activeInn.overs} ov · CRR {activeInn.runRate})
          </span>
        </div>

        <table className="w-full text-left text-xs sm:text-sm border-collapse tabular-nums">
          <thead>
            <tr className="border-b-2 border-[#f25f36] font-fb-stamp text-xs text-[#f25f36]">
              <th className="py-3 px-4">BATTER</th>
              <th className="py-3 px-2 hidden sm:table-cell">DISMISSAL</th>
              <th className="py-3 px-2 text-right">R</th>
              <th className="py-3 px-2 text-right">B</th>
              <th className="py-3 px-2 text-right">4S</th>
              <th className="py-3 px-2 text-right">6S</th>
              <th className="py-3 px-4 text-right">SR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {activeInn.battingCard.map((b) => (
              <tr key={b.name}>
                <td className="py-3 px-4">
                  <div className="font-bold text-[#faeed9]">
                    {b.name}
                    {!b.out && <span className="ml-1 text-[#f25f36]">*</span>}
                  </div>
                  <div className="sm:hidden text-[11px] text-[#faeed9]/65">{b.dismissal}</div>
                </td>
                <td className="py-3 px-2 hidden sm:table-cell text-xs font-fb-manic text-[#f25f36]">
                  {b.out ? (
                    <span className="font-sans font-normal normal-case tracking-normal text-[#faeed9]/70">
                      {b.dismissal}
                    </span>
                  ) : (
                    'NOT OUT'
                  )}
                </td>
                <td className="py-3 px-2 text-right font-fb-display text-base">{b.runs}</td>
                <td className="py-3 px-2 text-right text-[#faeed9]/75 font-fb-mono">{b.balls}</td>
                <td className="py-3 px-2 text-right font-fb-mono">{b.fours}</td>
                <td className="py-3 px-2 text-right font-fb-mono">{b.sixes}</td>
                <td className="py-3 px-4 text-right font-fb-mono text-[#faeed9]/80">{b.strikeRate}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/15 bg-[#1a1817] px-4 py-2.5 text-xs tabular-nums">
          <span className="font-fb-manic text-[#faeed9]/70">EXTRAS</span>
          <span className="font-fb-mono">
            <strong>{activeInn.extras.total}</strong>{' '}
            <span className="text-[#faeed9]/70">
              (wd {activeInn.extras.wides}, nb {activeInn.extras.noBalls}, b {activeInn.extras.byes}, lb {activeInn.extras.legByes})
            </span>
          </span>
        </div>
      </section>

      {activeInn.fallOfWickets.length > 0 && (
        <section
          className="border p-4"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <h3
            className="mb-2.5 font-fb-manic text-xs tracking-[0.16em]"
            style={{ color: 'var(--text-secondary)' }}
          >
            FALL OF WICKETS
          </h3>
          <div className="flex flex-wrap gap-2 text-xs tabular-nums font-fb-mono">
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
      <section className="overflow-x-auto border-2 border-[var(--border-subtle)] bg-[#121010] text-[#faeed9]">
        <div className="border-b border-white/15 px-4 py-3 font-fb-stamp text-sm text-[#f25f36] tracking-[0.14em]">
          {activeInn.bowlingTeam.toUpperCase()} BOWLING
        </div>
        <table className="w-full text-left text-xs sm:text-sm border-collapse tabular-nums">
          <thead>
            <tr className="border-b-2 border-[#f25f36] font-fb-stamp text-xs text-[#f25f36]">
              <th className="py-3 px-4">BOWLER</th>
              <th className="py-3 px-2 text-right">O</th>
              <th className="py-3 px-2 text-right">M</th>
              <th className="py-3 px-2 text-right">R</th>
              <th className="py-3 px-2 text-right">W</th>
              <th className="py-3 px-4 text-right">ECON</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {activeInn.bowlingCard.map((bw) => (
              <tr key={bw.name}>
                <td className="py-3 px-4 font-bold">{bw.name}</td>
                <td className="py-3 px-2 text-right font-fb-mono">{bw.overs}</td>
                <td className="py-3 px-2 text-right font-fb-mono text-[#faeed9]/75">{bw.maidens}</td>
                <td className="py-3 px-2 text-right font-fb-mono">{bw.runs}</td>
                <td className="py-3 px-2 text-right font-fb-display text-base text-[#f25f36]">
                  {bw.wickets}
                </td>
                <td className="py-3 px-4 text-right font-fb-mono text-[#faeed9]/80">{bw.economy}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
