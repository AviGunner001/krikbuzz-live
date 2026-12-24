import { Bell, BellOff, Moon, Radio, Shield, Sun, User as UserIcon, WifiOff } from 'lucide-react';
import type { ScoreboardSnapshot, User } from '../types';
import { BallBadge } from './BallBadge';

export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting' | 'synced' | 'offline';

interface ScoreboardHeaderProps {
  scoreboard: ScoreboardSnapshot | null;
  connectionStatus: ConnectionStatus;
  syncCount: number;
  simulatingOffline: boolean;
  offlineCountdown: number;
  onSimulateOffline: () => void;
  wicketAlertsEnabled: boolean;
  onToggleWicketAlerts: () => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  user: User | null;
  onOpenAuth: () => void;
  onOpenAdmin: () => void;
  newestOverBallSeq: number | null;
}

export function ScoreboardHeader({
  scoreboard,
  connectionStatus,
  syncCount,
  simulatingOffline,
  offlineCountdown,
  onSimulateOffline,
  wicketAlertsEnabled,
  onToggleWicketAlerts,
  darkMode,
  onToggleTheme,
  user,
  onOpenAuth,
  onOpenAdmin,
  newestOverBallSeq,
}: ScoreboardHeaderProps) {
  const connBadge = (() => {
    if (simulatingOffline) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-400 tabular-nums">
          <WifiOff className="h-3 w-3" />
          Offline Demo {offlineCountdown}s
        </span>
      );
    }
    if (connectionStatus === 'offline') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-medium text-rose-400">
          <WifiOff className="h-3 w-3" />
          Offline
        </span>
      );
    }
    if (connectionStatus === 'reconnecting' || connectionStatus === 'connecting') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-400">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
          Reconnecting
        </span>
      );
    }
    if (connectionStatus === 'synced') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-medium text-sky-300 tabular-nums">
          <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
          Synced (+{syncCount} missed)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
        LIVE
      </span>
    );
  })();

  return (
    <header
      className="sticky top-0 z-30 border-b backdrop-blur-md"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--bg-surface) 94%, transparent)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mx-auto max-w-3xl px-3 py-2.5 sm:px-4">
        {/* Top Utility Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-emerald-400" />
            <span className="text-sm font-bold tracking-tight">KRIKBUZZ</span>
            {connBadge}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onSimulateOffline}
              disabled={simulatingOffline}
              className="rounded-md border px-2 py-1 text-[11px] font-medium transition hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-50"
              style={{ borderColor: 'var(--border-subtle)' }}
              title="Simulate a 10-second network drop to test WebSocket reconnect replay"
            >
              {simulatingOffline ? `Offline (${offlineCountdown}s)` : 'Simulate Offline 10s'}
            </button>

            <button
              type="button"
              onClick={onToggleWicketAlerts}
              aria-pressed={wicketAlertsEnabled}
              title={wicketAlertsEnabled ? 'Wicket alerts enabled' : 'Enable wicket push notifications'}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                wicketAlertsEnabled
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-400'
                  : 'opacity-80 hover:opacity-100'
              }`}
              style={!wicketAlertsEnabled ? { borderColor: 'var(--border-subtle)' } : undefined}
            >
              {wicketAlertsEnabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">Alerts</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="rounded-md border p-1.5 transition hover:opacity-80"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>

            {user?.role === 'admin' && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="inline-flex items-center gap-1 rounded-md border border-amber-500/50 bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-300"
              >
                <Shield className="h-3.5 w-3.5" />
                Admin
              </button>
            )}

            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition hover:border-emerald-500/40"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <UserIcon className="h-3.5 w-3.5" />
              <span className="max-w-[84px] truncate">{user ? user.name : 'Sign In'}</span>
            </button>
          </div>
        </div>

        {/* Live Scoreboard */}
        {!scoreboard ? (
          <div className="py-3 animate-pulse space-y-2">
            <div className="h-6 w-48 rounded bg-slate-700/40" />
            <div className="h-4 w-64 rounded bg-slate-700/30" />
          </div>
        ) : (
          <div className="pt-2.5 space-y-2" aria-live="polite">
            <div className="flex items-baseline justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  <span className="font-semibold uppercase tracking-wider">
                    {scoreboard.teamHomeShort} vs {scoreboard.teamAwayShort}
                  </span>
                  <span>•</span>
                  <span className="truncate">Innings {scoreboard.innings} of 2</span>
                  {scoreboard.firstInningsSummary && (
                    <span className="hidden sm:inline tabular-nums">
                      • {scoreboard.firstInningsSummary.battingTeam} {scoreboard.firstInningsSummary.runs}/
                      {scoreboard.firstInningsSummary.wickets} ({scoreboard.firstInningsSummary.overs})
                    </span>
                  )}
                </div>

                <div className="mt-0.5 flex items-baseline gap-2.5">
                  <span className="text-lg font-bold tracking-tight sm:text-xl">
                    {scoreboard.battingTeam}
                  </span>
                  <span className="text-2xl font-extrabold tracking-tight tabular-nums sm:text-3xl">
                    {scoreboard.runs}/{scoreboard.wickets}
                  </span>
                  <span className="text-sm font-medium tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    ({scoreboard.overs}/{scoreboard.oversPerInnings} ov)
                  </span>
                </div>
              </div>

              <div className="text-right shrink-0 tabular-nums">
                <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  CRR <span className="font-bold text-emerald-400">{scoreboard.runRate}</span>
                </div>
                {scoreboard.target !== null && (
                  <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Tgt <span className="font-bold">{scoreboard.target}</span>
                    {scoreboard.requiredRunRate && (
                      <> · RRR <span className="font-bold text-amber-400">{scoreboard.requiredRunRate}</span></>
                    )}
                  </div>
                )}
                <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  P&apos;ship {scoreboard.partnership.runs} ({scoreboard.partnership.balls})
                </div>
              </div>
            </div>

            {scoreboard.resultText && (
              <div className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300">
                {scoreboard.resultText}
              </div>
            )}

            {/* Active Batters & Bowler Row */}
            <div
              className="grid grid-cols-1 gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs sm:grid-cols-2"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center justify-between gap-3 tabular-nums">
                <div className="flex items-center gap-1.5 truncate">
                  <span className="font-semibold text-emerald-400">*</span>
                  <span className="truncate font-semibold">{scoreboard.striker?.name ?? '—'}</span>
                  <span className="font-bold">
                    {scoreboard.striker?.runs ?? 0}({scoreboard.striker?.balls ?? 0})
                  </span>
                </div>
                <div className="flex items-center gap-1.5 truncate opacity-80">
                  <span className="truncate">{scoreboard.nonStriker?.name ?? '—'}</span>
                  <span>
                    {scoreboard.nonStriker?.runs ?? 0}({scoreboard.nonStriker?.balls ?? 0})
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 tabular-nums sm:border-l sm:pl-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                  Bowl: <strong style={{ color: 'var(--text-primary)' }}>{scoreboard.currentBowler?.name ?? '—'}</strong>
                </span>
                <span className="shrink-0 font-semibold">
                  {scoreboard.currentBowler?.wickets ?? 0}-{scoreboard.currentBowler?.runs ?? 0}{' '}
                  <span style={{ color: 'var(--text-secondary)' }}>({scoreboard.currentBowler?.overs ?? '0.0'})</span>
                </span>
              </div>
            </div>

            {/* Horizontal This Over Pill Strip */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
              <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                This Over
              </span>
              <div className="flex items-center gap-1.5">
                {scoreboard.thisOver.length === 0 ? (
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    New over starting...
                  </span>
                ) : (
                  scoreboard.thisOver.map((pill) => (
                    <BallBadge
                      key={pill.seq}
                      pill={pill}
                      isNew={newestOverBallSeq === pill.seq}
                    />
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
