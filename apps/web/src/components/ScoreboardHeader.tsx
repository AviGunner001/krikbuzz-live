import { useEffect, useState } from 'react';
import { Bell, BellOff, Moon, Shield, Sun, User as UserIcon, WifiOff } from 'lucide-react';
import type { ScoreboardSnapshot, User } from '../types';
import { BallBadge } from './BallBadge';

export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting' | 'synced' | 'offline';
export type NavTabId = 'live' | 'scorecard' | 'predict' | 'chat' | 'ask';

const DRAWER_LINKS: { id: NavTabId; label: string }[] = [
  { id: 'live', label: 'LIVE FEED' },
  { id: 'scorecard', label: 'SCORECARD' },
  { id: 'predict', label: 'PREDICTIONS' },
  { id: 'chat', label: 'FAN STANDS' },
  { id: 'ask', label: 'ASK THE MATCH' },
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
  onPrefetchTab?: (tab: NavTabId) => void;
  latestSeq?: number;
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
  onPrefetchTab,
  latestSeq,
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
        <span className="inline-flex items-center gap-1.5 bg-[#f25f36] px-2.5 py-1 font-fb-stamp text-xs tracking-wider text-[#1a1a1a] tabular-nums">
          <WifiOff className="h-3 w-3" />
          OFFLINE DEMO {offlineCountdown}S
        </span>
      );
    }
    if (connectionStatus === 'offline') {
      return (
        <span className="inline-flex items-center gap-1.5 border border-rose-500/80 bg-rose-500/20 px-2.5 py-1 font-fb-stamp text-xs tracking-wider text-rose-400">
          <WifiOff className="h-3 w-3" />
          OFFLINE
        </span>
      );
    }
    if (connectionStatus === 'reconnecting' || connectionStatus === 'connecting') {
      return (
        <span className="inline-flex items-center gap-1.5 border border-[#e9c46a]/65 bg-[#e9c46a]/15 px-2.5 py-1 font-fb-stamp text-xs tracking-wider text-[#e9c46a]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#e9c46a]" />
          RECONNECTING
        </span>
      );
    }
    if (connectionStatus === 'synced') {
      return (
        <span className="inline-flex items-center gap-1.5 bg-[#faeed9] px-2.5 py-1 font-fb-stamp text-xs tracking-wider text-[#1a1a1a] tabular-nums">
          <span className="h-1.5 w-1.5 rounded-full bg-[#f25f36]" />
          SYNCED (+{syncCount} MISSED)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-2 bg-[#f25f36] px-2.5 py-1 font-fb-stamp text-xs tracking-wider text-[#1a1a1a]">
        <span className="h-2 w-2 rounded-full bg-[#1a1a1a] live-dot" />
        LIVE • REEL #01
      </span>
    );
  })();

  const handleDrawerJump = (tabId: NavTabId) => {
    onSelectTab?.(tabId);
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const seqText =
    typeof latestSeq === 'number' && latestSeq > 0
      ? `WS SEQ #${String(latestSeq).padStart(3, '0')}`
      : 'WS REPLAY ON';

  return (
    <>
      {menuOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50"
          onClick={() => setMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      <header
        className="sticky top-0 z-40 border-b"
        style={{
          backgroundColor: 'var(--bg-canvas)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div
          className="relative z-50 mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-10 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
          style={{ backgroundColor: 'var(--bg-canvas)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {connBadge}
            <span
              className="hidden md:inline font-fb-manic text-[11px] tabular-nums truncate"
              style={{ color: 'var(--text-secondary)' }}
            >
              {seqText}
            </span>
          </div>

          <a
            href="#top"
            className="hidden sm:flex flex-col items-center text-center select-none group"
          >
            <span className="text-[10px] font-fb-manic tracking-[0.22em] text-[#f25f36]">
              BIG MATCH / SMALL SCREEN
            </span>
            <span className="rough-edges font-fb-display text-xl md:text-2xl tracking-tight leading-none">
              KRIKBUZZ <span className="text-[#f25f36]">LIVE</span>
            </span>
          </a>

          <a
            href="#top"
            className="sm:hidden flex items-center gap-1.5 select-none"
          >
            <span className="rough-edges font-fb-display text-lg tracking-tight leading-none">
              KRIKBUZZ <span className="text-[#f25f36]">LIVE</span>
            </span>
          </a>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onSimulateOffline}
              disabled={simulatingOffline}
              className="fb-btn border px-2 py-1 text-[11px] font-fb-stamp tracking-wider hover:border-[#f25f36] hover:text-[#f25f36] disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
              title="Simulate a 10-second network drop to test WebSocket reconnect replay"
            >
              {simulatingOffline ? `OFFLINE (${offlineCountdown}S)` : 'SIM OFFLINE 10S'}
            </button>

            <button
              type="button"
              onClick={onToggleWicketAlerts}
              aria-pressed={wicketAlertsEnabled}
              title={wicketAlertsEnabled ? 'Wicket alerts enabled' : 'Enable wicket push notifications'}
              className={`fb-btn inline-flex items-center gap-1 border px-2 py-1 text-[11px] font-fb-stamp tracking-wider ${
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
              <span className="hidden lg:inline">ALERTS</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              title={darkMode ? 'Switch to Bone Paper theme' : 'Switch to 16mm Dark theme'}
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
                className="fb-btn inline-flex items-center gap-1 border border-[#f25f36] bg-[#f25f36]/15 px-2 py-1 text-[11px] font-fb-stamp tracking-wider text-[#f25f36]"
              >
                <Shield className="h-3.5 w-3.5" />
                ADMIN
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
              <span className="max-w-[78px] truncate">{user ? user.name : 'Sign In'}</span>
            </button>

            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-controls="zine-menu-drawer"
              aria-label={menuOpen ? 'Close match navigation drawer' : 'Open match navigation drawer'}
              className="fb-btn ml-0.5 flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full bg-[#f25f36] text-[#1a1a1a] border-2 border-[#faeed9]/30 shadow-lg cursor-pointer"
              title="Open Match Zine Menu"
            >
              {menuOpen ? (
                <span className="font-fb-display text-xl leading-none">×</span>
              ) : (
                <span className="flex flex-col gap-1">
                  <span className="block w-4 h-0.5 bg-[#1a1a1a]" />
                  <span className="block w-4 h-0.5 bg-[#1a1a1a]" />
                  <span className="block w-3 h-0.5 bg-[#1a1a1a]" />
                </span>
              )}
            </button>
          </div>
        </div>

        <div
          id="zine-menu-drawer"
          className={`zine-menu-drawer ${menuOpen ? 'open' : ''} absolute inset-x-0 top-full z-30 max-h-[calc(100dvh-4.5rem)] overflow-y-auto bone-paper torn-bottom-edge shadow-2xl border-b-4 border-[#f25f36]`}
          role="dialog"
          aria-label="Match Centre Navigation"
          aria-hidden={!menuOpen}
        >
          <div className="mx-auto max-w-[1440px] px-5 sm:px-10 lg:px-16 py-7 sm:py-10 pb-14">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-end">
              <nav
                className="md:col-span-8 flex flex-col items-start gap-1.5 sm:gap-2.5"
                aria-label="Drawer Section Jumps"
              >
                {DRAWER_LINKS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-active={activeTab === item.id ? 'true' : 'false'}
                    onMouseEnter={() => onPrefetchTab?.(item.id)}
                    onFocus={() => onPrefetchTab?.(item.id)}
                    onClick={() => handleDrawerJump(item.id)}
                    className="menu-link-item font-fb-display text-3xl sm:text-5xl text-[#1a1a1a] cursor-pointer text-left"
                  >
                    {item.label}
                  </button>
                ))}
              </nav>

              <div className="md:col-span-4 space-y-3 border-t-2 md:border-t-0 md:border-l-2 border-[#1a1a1a]/20 pt-4 md:pt-0 md:pl-8">
                <p className="font-fb-manic text-base sm:text-lg text-[#f25f36]">
                  <span className="strike-hand text-[#f25f36]">MUMBAI × MELBOURNE</span>
                </p>
                <p className="text-xs sm:text-sm font-semibold text-[#1a1a1a]/80 leading-relaxed">
                  Every delivery sequenced on Durable Object SQLite, broadcast over WebSockets with zero-gap{' '}
                  <code className="px-1 py-0.5 bg-[#1a1a1a] text-[#faeed9] text-xs font-fb-mono">
                    since=seq
                  </code>{' '}
                  replay.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <span className="px-2.5 py-1 bg-[#1a1a1a] text-[#faeed9] font-fb-stamp text-xs">
                    PWA OFFLINE READY
                  </span>
                  <span className="px-2.5 py-1 bg-[#f25f36] text-[#1a1a1a] font-fb-stamp text-xs">
                    T5 DEMO SERIES
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      <section className="relative overflow-hidden border-b" style={{ borderColor: 'var(--border-subtle)' }}>
        <div
          className={`relative px-4 sm:px-8 lg:px-10 pt-6 pb-8 sm:py-10 min-h-[290px] sm:min-h-[304px] ${
            darkMode
              ? 'bg-gradient-to-b from-[#171210] via-[#0d0c0c] to-[#0a0909]'
              : 'bg-gradient-to-b from-[#f4e5cb] via-[#faeed9] to-[#faeed9]'
          }`}
        >
          <svg
            className="absolute inset-0 w-full h-full opacity-20 pointer-events-none"
            viewBox="0 0 1200 440"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <polygon points="150,0 480,440 50,440" fill="url(#beamGrad)" />
            <polygon points="1050,0 1150,440 720,440" fill="url(#beamGrad)" />
            <line
              x1="0"
              y1="360"
              x2="1200"
              y2="360"
              stroke={darkMode ? '#faeed9' : '#1a1a1a'}
              strokeWidth="1"
              strokeDasharray="8 8"
            />
            <line
              x1="600"
              y1="100"
              x2="600"
              y2="440"
              stroke="#f25f36"
              strokeWidth="1"
              strokeDasharray="4 10"
            />
            <defs>
              <linearGradient id="beamGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f25f36" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#0a0909" stopOpacity="0" />
              </linearGradient>
            </defs>
          </svg>

          {!scoreboard ? (
            <div className="relative z-10 space-y-5">
              <div
                className="flex items-center justify-between pb-3 border-b text-xs font-fb-manic"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                <span>LIVE MATCH WIRE // HYDRATING...</span>
                <span>T5 SERIES</span>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
                <div className="lg:col-span-8 space-y-3">
                  <div className="h-4 w-56 bg-[#f25f36]/20" />
                  <div className="h-14 sm:h-16 w-72 bg-[#f25f36]/25" />
                  <div className="h-8 w-80 bg-[#f25f36]/15" />
                </div>
                <div
                  className="lg:col-span-4 border-2 border-[#f25f36]/45 p-4 h-[148px]"
                  style={{ backgroundColor: 'var(--bg-surface)' }}
                />
              </div>
              <div className="h-7 w-64 bg-[#f25f36]/10" />
            </div>
          ) : (
            <div className="relative z-10 space-y-5" aria-live="polite">
              <div
                className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b text-xs font-fb-manic"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[#f25f36]">
                    {scoreboard.teamHomeShort} VS {scoreboard.teamAwayShort}
                  </span>
                  <span>//</span>
                  <span>{scoreboard.battingTeam} BATTING</span>
                  {scoreboard.firstInningsSummary && (
                    <>
                      <span className="hidden sm:inline">//</span>
                      <span className="hidden sm:inline tabular-nums">
                        {scoreboard.firstInningsSummary.battingTeam}{' '}
                        {scoreboard.firstInningsSummary.runs}/
                        {scoreboard.firstInningsSummary.wickets} ({scoreboard.firstInningsSummary.overs})
                      </span>
                    </>
                  )}
                </div>
                <span className={darkMode ? 'text-[#e9c46a]' : 'text-[#1a1a1a] font-bold'}>
                  INNINGS {scoreboard.innings} OF 2
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
                <div className="lg:col-span-8">
                  <p
                    className="font-fb-manic text-xs sm:text-sm tracking-[0.18em] mb-1.5"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {scoreboard.teamHome} VS {scoreboard.teamAway} • LIVE MATCH CENTRE
                  </p>

                  <h1 className="font-fb-display text-4xl sm:text-6xl md:text-7xl tracking-tight leading-none rough-edges flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
                    <span className="stroke-flesh">
                      {scoreboard.battingTeam === scoreboard.teamHome
                        ? scoreboard.teamHomeShort
                        : scoreboard.teamAwayShort}
                    </span>
                    <span className="stroke-flesh-filled tabular-nums">
                      {scoreboard.runs}/{scoreboard.wickets}
                    </span>
                    <span className="text-xl sm:text-3xl font-fb-stamp tabular-nums">
                      ({scoreboard.overs}/{scoreboard.oversPerInnings} OV)
                    </span>
                  </h1>

                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    <h2 className="font-fb-display text-xl sm:text-3xl text-[#f25f36] tracking-tight rough-edges inline-flex items-end gap-2">
                      <span>
                        WHERE PACE MEETS PRECISION
                        <span style={{ color: 'var(--text-primary)' }}>.</span>
                      </span>
                      <svg
                        width="34"
                        height="34"
                        viewBox="0 0 36 36"
                        fill="none"
                        className="inline-block -mb-0.5 shrink-0"
                        aria-hidden="true"
                      >
                        <path
                          d="M9 32 L11 10 M17 32 L17 9 M24 32 L22 11"
                          stroke={darkMode ? '#faeed9' : '#1a1a1a'}
                          strokeWidth="2.2"
                          strokeLinecap="round"
                        />
                        <path
                          d="M9 10 L17 8 L23 10"
                          stroke="#f25f36"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                        />
                        <circle cx="29" cy="7" r="4" fill="#f25f36" />
                        <path d="M27 5 Q30 7 31 9" stroke="#1a1a1a" strokeWidth="1.3" />
                      </svg>
                    </h2>
                  </div>

                  {scoreboard.resultText ? (
                    <div className="mt-3 bone-paper border-l-4 border-[#f25f36] px-3.5 py-2 text-xs sm:text-sm font-fb-manic text-[#1a1a1a]">
                      {scoreboard.resultText}
                    </div>
                  ) : (
                    <p
                      className="mt-2 max-w-2xl font-fb-manic text-xs sm:text-sm leading-snug"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      SUB-SECOND WEBSOCKET DELIVERY. ZERO-GAP RECONNECT REPLAY. AI COMMENTARY THAT NEVER INVENTS A NUMBER.
                    </p>
                  )}
                </div>

                <div
                  className="lg:col-span-4 border-2 border-[#f25f36] p-4 space-y-2.5"
                  style={{ backgroundColor: 'var(--bg-surface)' }}
                >
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 border-b pb-2"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <span className="font-fb-stamp text-sm text-[#f25f36]">AT THE CREASE</span>
                    <div className="flex items-center gap-2 font-fb-stamp text-sm tabular-nums">
                      <span>CRR {scoreboard.runRate}</span>
                      {scoreboard.target !== null && (
                        <span className="text-[#f25f36]">
                          · TGT {scoreboard.target}
                          {scoreboard.requiredRunRate ? ` (RRR ${scoreboard.requiredRunRate})` : ''}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold truncate">
                        {scoreboard.striker?.name ?? '—'} <span className="text-[#f25f36]">*</span>
                      </span>
                      <span className="font-fb-mono font-bold text-[#f25f36] tabular-nums shrink-0">
                        {scoreboard.striker?.runs ?? 0} ({scoreboard.striker?.balls ?? 0})
                      </span>
                    </div>

                    <div
                      className="flex items-center justify-between gap-2"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span className="truncate">{scoreboard.nonStriker?.name ?? '—'}</span>
                      <span className="font-fb-mono tabular-nums shrink-0">
                        {scoreboard.nonStriker?.runs ?? 0} ({scoreboard.nonStriker?.balls ?? 0})
                      </span>
                    </div>

                    <div
                      className="pt-2 border-t flex items-center justify-between gap-2 text-xs font-fb-manic"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <span style={{ color: 'var(--text-secondary)' }}>
                        BOWLER: <span style={{ color: 'var(--text-primary)' }}>{scoreboard.currentBowler?.name ?? '—'}</span>
                      </span>
                      <span className="text-[#f25f36] tabular-nums shrink-0">
                        {scoreboard.currentBowler?.wickets ?? 0}-{scoreboard.currentBowler?.runs ?? 0} (
                        {scoreboard.currentBowler?.overs ?? '0.0'})
                      </span>
                    </div>

                    <div
                      className="pt-1.5 border-t flex items-center justify-between gap-2 text-[11px] font-fb-mono"
                      style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                    >
                      <span>PARTNERSHIP</span>
                      <span className="font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {scoreboard.partnership.runs} ({scoreboard.partnership.balls})
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pt-1">
                <span
                  className="shrink-0 font-fb-manic text-[11px] tracking-[0.16em]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  THIS OVER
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
      </section>
    </>
  );
}
