import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Bell,
  BellOff,
  Menu,
  Moon,
  Shield,
  Sun,
  User as UserIcon,
  WifiOff,
  X,
} from 'lucide-react';
import type { ScoreboardSnapshot, User } from '../types';
import { BallBadge } from './BallBadge';

export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting' | 'synced' | 'offline';
export type NavTabId = 'live' | 'scorecard' | 'predict' | 'chat' | 'ask';

const DRAWER_LINKS: { id: NavTabId; num: string; label: string; sub: string }[] = [
  { id: 'live', num: '01', label: 'LIVE STREAM', sub: 'Ball-by-ball sequenced ledger' },
  { id: 'scorecard', num: '02', label: 'SCORECARD', sub: 'Batting, bowling & offline cache' },
  { id: 'predict', num: '03', label: 'OVER PREDICT', sub: 'Lock runs bucket & leaderboard' },
  { id: 'chat', num: '04', label: 'FAN CHAT', sub: 'Moderated live stadium banter' },
  { id: 'ask', num: '05', label: 'ASK MATCH AI', sub: 'Grounded data + voice query' },
];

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
  activeTab?: NavTabId;
  onSelectTab?: (tab: NavTabId) => void;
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
  activeTab = 'live',
  onSelectTab,
}: ScoreboardHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [menuOpen]);

  const connBadge = (() => {
    if (simulatingOffline) {
      return (
        <span className="inline-flex items-center gap-1.5 border border-[#f25f36] bg-[#f25f36]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#f25f36] tabular-nums">
          <WifiOff className="h-3 w-3" />
          Offline Demo {offlineCountdown}s
        </span>
      );
    }
    if (connectionStatus === 'offline') {
      return (
        <span className="inline-flex items-center gap-1.5 border border-rose-500/70 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-400">
          <WifiOff className="h-3 w-3" />
          Offline
        </span>
      );
    }
    if (connectionStatus === 'reconnecting' || connectionStatus === 'connecting') {
      return (
        <span className="inline-flex items-center gap-1.5 border border-amber-400/60 bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-300 animate-pulse" />
          Reconnecting
        </span>
      );
    }
    if (connectionStatus === 'synced') {
      return (
        <span className="inline-flex items-center gap-1.5 border border-[#faeed9]/45 bg-[#faeed9]/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider tabular-nums">
          <span className="h-1.5 w-1.5 rounded-full bg-[#f25f36]" />
          Synced (+{syncCount} missed)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 border border-[#f25f36]/75 bg-[#f25f36] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#1a1a1a]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#1a1a1a] animate-pulse" />
        LIVE
      </span>
    );
  })();

  const handleDrawerJump = (tabId: NavTabId) => {
    onSelectTab?.(tabId);
    setMenuOpen(false);
  };

  return (
    <header
      className="sticky top-0 z-30 border-b backdrop-blur-md transition-colors duration-300"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 93%, transparent)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mx-auto max-w-4xl px-3 py-2.5 sm:px-5">
        {/* Top Editorial Masthead & Organized Utility Controls */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {/* Left: Brand Stamp & Live Connection Badge */}
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#f25f36] font-fb-display text-xs text-[#1a1a1a]"
              aria-hidden="true"
            >
              KB
            </span>
            <div className="leading-none">
              <div className="flex items-center gap-2">
                <span className="font-fb-display text-sm tracking-tight sm:text-base">
                  KRIKBUZZ
                </span>
                {connBadge}
              </div>
              <p
                className="hidden sm:block text-[10px] font-fb-stamp uppercase tracking-[0.18em] mt-0.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                BIG MATCH / SMALL SCREEN
              </p>
            </div>
          </div>

          {/* Right: Streamlined Action Strip + Circular Zine Menu Toggle */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onSimulateOffline}
              disabled={simulatingOffline}
              className="fb-btn border px-2 py-1 text-[11px] font-semibold uppercase tracking-wide hover:border-[#f25f36] hover:text-[#f25f36] disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
              title="Simulate a 10-second network drop to test WebSocket reconnect replay"
            >
              {simulatingOffline ? `Offline (${offlineCountdown}s)` : 'Simulate Offline 10s'}
            </button>

            <button
              type="button"
              onClick={onToggleWicketAlerts}
              aria-pressed={wicketAlertsEnabled}
              title={wicketAlertsEnabled ? 'Wicket alerts enabled' : 'Enable wicket push notifications'}
              className={`fb-btn inline-flex items-center gap-1 border px-2 py-1 text-[11px] font-semibold uppercase tracking-wide ${
                wicketAlertsEnabled
                  ? 'border-[#f25f36] bg-[#f25f36] text-[#1a1a1a]'
                  : 'opacity-85 hover:border-[#f25f36]'
              }`}
              style={
                !wicketAlertsEnabled
                  ? { backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }
                  : undefined
              }
            >
              {wicketAlertsEnabled ? (
                <Bell className="h-3.5 w-3.5" />
              ) : (
                <BellOff className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">Alerts</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              title={darkMode ? 'Switch to Bone Paper light theme' : 'Switch to 16mm Dark theme'}
              className="fb-btn border p-1.5 hover:border-[#f25f36]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>

            {user?.role === 'admin' && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="fb-btn inline-flex items-center gap-1 border border-[#f25f36] bg-[#f25f36]/15 px-2 py-1 text-[11px] font-bold uppercase tracking-wide text-[#f25f36]"
              >
                <Shield className="h-3.5 w-3.5" />
                Admin
              </button>
            )}

            <button
              type="button"
              onClick={onOpenAuth}
              className="fb-btn inline-flex items-center gap-1 border px-2 py-1 text-[11px] font-semibold hover:border-[#f25f36]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <UserIcon className="h-3.5 w-3.5 text-[#f25f36]" />
              <span className="max-w-[84px] truncate">{user ? user.name : 'Sign In'}</span>
            </button>

            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-controls="zine-menu-drawer"
              aria-label={menuOpen ? 'Close match navigation drawer' : 'Open match navigation drawer'}
              className="fb-btn inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#f25f36] text-[#1a1a1a] shadow-sm sm:h-9 sm:w-9"
              title="Open Match Zine Menu"
            >
              {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Live Scoreboard Stage */}
        {!scoreboard ? (
          <div className="py-3 animate-pulse space-y-2">
            <div className="h-6 w-48 bg-[#f25f36]/20" />
            <div className="h-4 w-64 bg-[#f25f36]/10" />
          </div>
        ) : (
          <div className="pt-2.5 space-y-2" aria-live="polite">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="min-w-0">
                <div
                  className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-fb-stamp uppercase tracking-[0.14em]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span className="text-[#f25f36] font-bold">
                    {scoreboard.teamHomeShort} VS {scoreboard.teamAwayShort}
                  </span>
                  <span>/</span>
                  <span>INNINGS {scoreboard.innings} OF 2</span>
                  {scoreboard.firstInningsSummary && (
                    <span className="hidden sm:inline tabular-nums">
                      / {scoreboard.firstInningsSummary.battingTeam}{' '}
                      {scoreboard.firstInningsSummary.runs}/
                      {scoreboard.firstInningsSummary.wickets} ({scoreboard.firstInningsSummary.overs})
                    </span>
                  )}
                </div>

                <div className="mt-0.5 flex flex-wrap items-baseline gap-2.5">
                  <span className="font-fb-display text-lg uppercase tracking-tight sm:text-xl">
                    {scoreboard.battingTeam}
                  </span>
                  <span className="font-fb-display text-3xl leading-none tracking-tight tabular-nums sm:text-4xl">
                    {scoreboard.runs}
                    <span className="text-[#f25f36]">/</span>
                    {scoreboard.wickets}
                  </span>
                  <span
                    className="font-fb-mono text-xs font-semibold tabular-nums sm:text-sm"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    ({scoreboard.overs}/{scoreboard.oversPerInnings} ov)
                  </span>
                </div>
              </div>

              <div className="text-right shrink-0 tabular-nums border-l pl-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  CRR <span className="font-fb-display text-[#f25f36]">{scoreboard.runRate}</span>
                </div>
                {scoreboard.target !== null && (
                  <div className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    Tgt <strong>{scoreboard.target}</strong>
                    {scoreboard.requiredRunRate && (
                      <>
                        {' '}
                        · RRR <span className="font-bold text-[#f25f36]">{scoreboard.requiredRunRate}</span>
                      </>
                    )}
                  </div>
                )}
                <div className="text-[11px] font-fb-mono" style={{ color: 'var(--text-secondary)' }}>
                  P&apos;ship {scoreboard.partnership.runs} ({scoreboard.partnership.balls})
                </div>
              </div>
            </div>

            {scoreboard.resultText && (
              <div className="bone-paper border-l-4 border-[#f25f36] px-3 py-1.5 text-xs font-bold uppercase tracking-wide">
                {scoreboard.resultText}
              </div>
            )}

            {/* Active Batters & Bowler Strip */}
            <div
              className="grid grid-cols-1 gap-1.5 border px-2.5 py-1.5 text-xs sm:grid-cols-2"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center justify-between gap-3 tabular-nums">
                <div className="flex items-center gap-1.5 truncate">
                  <span className="font-black text-[#f25f36]">*</span>
                  <span className="truncate font-bold">{scoreboard.striker?.name ?? '—'}</span>
                  <span className="font-fb-mono font-bold">
                    {scoreboard.striker?.runs ?? 0}({scoreboard.striker?.balls ?? 0})
                  </span>
                </div>
                <div className="flex items-center gap-1.5 truncate opacity-75">
                  <span className="truncate">{scoreboard.nonStriker?.name ?? '—'}</span>
                  <span className="font-fb-mono">
                    {scoreboard.nonStriker?.runs ?? 0}({scoreboard.nonStriker?.balls ?? 0})
                  </span>
                </div>
              </div>

              <div
                className="flex items-center justify-between gap-2 tabular-nums sm:border-l sm:pl-3"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                  Bowl:{' '}
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {scoreboard.currentBowler?.name ?? '—'}
                  </strong>
                </span>
                <span className="shrink-0 font-fb-mono font-bold">
                  {scoreboard.currentBowler?.wickets ?? 0}-{scoreboard.currentBowler?.runs ?? 0}{' '}
                  <span style={{ color: 'var(--text-secondary)' }}>
                    ({scoreboard.currentBowler?.overs ?? '0.0'})
                  </span>
                </span>
              </div>
            </div>

            {/* Horizontal This Over Ball Strip */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
              <span
                className="shrink-0 font-fb-stamp text-[11px] font-bold uppercase tracking-[0.16em]"
                style={{ color: 'var(--text-secondary)' }}
              >
                This Over
              </span>
              <div className="flex items-center gap-1.5">
                {scoreboard.thisOver.length === 0 ? (
                  <span className="text-xs italic" style={{ color: 'var(--text-secondary)' }}>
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

      {/* Slide-Down Torn Bone-Paper Navigation Drawer */}
      {menuOpen && (
        <div
          id="zine-menu-drawer"
          className="torn-bottom-edge bone-paper fb-drawer-slide border-t-2 border-[#1a1a1a] px-4 pt-4 pb-8 shadow-2xl"
        >
          <div className="mx-auto max-w-4xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1a1a1a]/20 pb-2 mb-3">
              <span className="font-fb-stamp text-xs font-bold uppercase tracking-[0.2em] text-[#1a1a1a]/75">
                STADIUM INDEX / TAP SECTION TO JUMP
              </span>
              <span className="strike-hand font-fb-display text-xs uppercase text-[#1a1a1a]">
                MUMBAI × MELBOURNE
              </span>
            </div>

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {DRAWER_LINKS.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-active={isActive ? 'true' : 'false'}
                    onClick={() => handleDrawerJump(item.id)}
                    className={`menu-link-item flex items-center justify-between border border-[#1a1a1a]/25 px-3 py-2.5 text-left ${
                      isActive ? 'text-[#1a1a1a]' : 'text-[#1a1a1a]'
                    }`}
                  >
                    <div className="flex items-baseline gap-2.5">
                      <span className="font-fb-mono text-[11px] font-bold opacity-75">
                        {item.num}
                      </span>
                      <div>
                        <div className="font-fb-display text-sm uppercase tracking-tight">
                          {item.label}
                        </div>
                        <div className="text-[11px] opacity-80">{item.sub}</div>
                      </div>
                    </div>
                    <ArrowUpRight className="h-4 w-4 shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
