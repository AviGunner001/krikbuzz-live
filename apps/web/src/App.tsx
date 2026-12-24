import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  Activity,
  BarChart3,
  MessageSquare,
  Sparkles,
  Target,
} from 'lucide-react';
import {
  apiFetch,
  ApiError,
  clearStoredAuth,
  getStoredAuth,
  loadScorecardCache,
  saveScorecardCache,
  saveStoredAuth,
} from './lib/api';
import {
  requestWicketNotificationPermission,
  showWicketNotification,
} from './lib/notifications';
import type {
  BallEvent,
  ChatMessage,
  InningsSummaryEvent,
  LeaderboardEntry,
  MatchFacts,
  MatchOverview,
  PredictionBucket,
  PredictionRecord,
  ScoreboardSnapshot,
  User,
  WsEvent,
} from './types';
import { ScoreboardHeader, type ConnectionStatus } from './components/ScoreboardHeader';
import { LiveFeedTab } from './components/LiveFeedTab';
import { ScorecardTab } from './components/ScorecardTab';
import { PredictTab } from './components/PredictTab';
import { ChatTab } from './components/ChatTab';
import { AskMatchTab } from './components/AskMatchTab';
import { AuthModal } from './components/AuthModal';
import { AdminDrawer } from './components/AdminDrawer';

type TabId = 'live' | 'scorecard' | 'predict' | 'chat' | 'ask';

const TABS: { id: TabId; label: string; icon: typeof Activity }[] = [
  { id: 'live', label: 'Live', icon: Activity },
  { id: 'scorecard', label: 'Scorecard', icon: BarChart3 },
  { id: 'predict', label: 'Predict', icon: Target },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', icon: Sparkles },
];

const MATCH_ID = 'demo';

export function App() {
  const [darkMode, setDarkMode] = useState(true);
  const [activeTab, setActiveTab] = useState<TabId>('live');
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Auth state
  const [auth, setAuth] = useState<{ token: string | null; user: User | null }>(() =>
    getStoredAuth(),
  );
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [adminDrawerOpen, setAdminDrawerOpen] = useState(false);

  // Match & stream state
  const [loading, setLoading] = useState(true);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [scoreboard, setScoreboard] = useState<ScoreboardSnapshot | null>(null);
  const [facts, setFacts] = useState<MatchFacts | null>(null);
  const [summaries, setSummaries] = useState<InningsSummaryEvent[]>([]);
  const [isOfflineSnapshot, setIsOfflineSnapshot] = useState(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);

  // WS & offline replay demo state
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [syncCount, setSyncCount] = useState(0);
  const [simulatingOffline, setSimulatingOffline] = useState(false);
  const [offlineCountdown, setOfflineCountdown] = useState(0);
  const [newestBallSeq, setNewestBallSeq] = useState<number | null>(null);

  // Wicket alerts
  const [wicketAlertsEnabled, setWicketAlertsEnabled] = useState(false);
  const [wicketBanner, setWicketBanner] = useState<string | null>(null);

  // Predictions & Leaderboard
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [predictSubmitting, setPredictSubmitting] = useState(false);
  const [predictError, setPredictError] = useState<string | null>(null);

  // Fan Chat
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatCooldown, setChatCooldown] = useState(0);
  const [chatSending, setChatSending] = useState(false);

  const lastSeqRef = useRef<number>(0);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const disposedRef = useRef(false);
  const simulatingOfflineRef = useRef(false);
  const reconnectingFromOfflineRef = useRef(false);
  const replayBatchCountRef = useRef(0);
  const wicketAlertsRef = useRef(false);
  const refreshPredictionsRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    wicketAlertsRef.current = wicketAlertsEnabled;
  }, [wicketAlertsEnabled]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  // Cooldown timer for chat 429
  useEffect(() => {
    if (chatCooldown <= 0) return;
    const t = setTimeout(() => setChatCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [chatCooldown]);

  const refreshMatchState = useCallback(async () => {
    try {
      const data = await apiFetch<{ matches: MatchOverview[] }>('/api/matches');
      const demo = data.matches.find((m) => m.id === MATCH_ID) ?? data.matches[0];
      if (!demo) return;
      setScoreboard(demo.scoreboard);
      setFacts(demo.facts);
      setSummaries(demo.inningsSummaries ?? []);
      setIsOfflineSnapshot(false);
      saveScorecardCache(MATCH_ID, demo.facts, demo.scoreboard);
    } catch {
      const cached = loadScorecardCache(MATCH_ID);
      if (cached) {
        setFacts(cached.facts);
        setScoreboard(cached.scoreboard);
        setCachedAt(cached.cachedAt);
        setIsOfflineSnapshot(true);
      }
    }
  }, []);

  const refreshPredictions = useCallback(async () => {
    try {
      const lbRes = await apiFetch<{ leaderboard: LeaderboardEntry[] }>(
        `/api/matches/${MATCH_ID}/leaderboard`,
      );
      setLeaderboard(lbRes.leaderboard);
    } catch {
      // Ignore transient offline error
    }
    if (!auth.token) {
      setPredictions([]);
      return;
    }
    try {
      const predRes = await apiFetch<{ predictions: PredictionRecord[] }>(
        `/api/matches/${MATCH_ID}/predictions`,
      );
      setPredictions(predRes.predictions);
    } catch {
      // Ignore
    }
  }, [auth.token]);

  useEffect(() => {
    refreshPredictionsRef.current = refreshPredictions;
  }, [refreshPredictions]);

  // Initial hydration + WebSocket startup (avoids concurrent seq=0 race)
  useEffect(() => {
    let active = true;
    disposedRef.current = false;

    const loadInitial = async () => {
      setLoading(true);
      try {
        const [matchRes, ballsRes, chatRes] = await Promise.all([
          apiFetch<{ matches: MatchOverview[] }>('/api/matches'),
          apiFetch<{ balls: BallEvent[] }>(`/api/matches/${MATCH_ID}/balls?since=0`),
          apiFetch<{ messages: ChatMessage[] }>(`/api/matches/${MATCH_ID}/chat`),
        ]);
        if (!active) return;

        const demo = matchRes.matches.find((m) => m.id === MATCH_ID) ?? matchRes.matches[0];
        if (demo) {
          setScoreboard(demo.scoreboard);
          setFacts(demo.facts);
          setSummaries(demo.inningsSummaries ?? []);
          setIsOfflineSnapshot(false);
          saveScorecardCache(MATCH_ID, demo.facts, demo.scoreboard);
        }

        const initialBalls = ballsRes.balls;
        if (initialBalls.length > 0) {
          const latest = initialBalls[initialBalls.length - 1];
          if (latest.seq > lastSeqRef.current) {
            lastSeqRef.current = latest.seq;
            setBalls(initialBalls.filter((b) => b.cycle === latest.cycle).slice(-120));
          }
        }

        setChatMessages(chatRes.messages);
        await refreshPredictions();
      } catch {
        if (!active) return;
        const cached = loadScorecardCache(MATCH_ID);
        if (cached) {
          setFacts(cached.facts);
          setScoreboard(cached.scoreboard);
          setCachedAt(cached.cachedAt);
          setIsOfflineSnapshot(true);
        }
        setConnectionStatus('offline');
      } finally {
        if (active) {
          setLoading(false);
          connectWs();
        }
      }
    };

    void loadInitial();
    return () => {
      active = false;
      disposedRef.current = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      wsRef.current?.close();
      wsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Refresh user predictions when auth token changes
  useEffect(() => {
    void refreshPredictions();
  }, [refreshPredictions]);

  // WebSocket connect with Reconnect Replay Protocol
  const connectWs = useCallback(() => {
    if (disposedRef.current || simulatingOfflineRef.current) return;
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsBase =
      import.meta.env.VITE_WS_ORIGIN ||
      (window.location.hostname.endsWith('.vercel.app')
        ? 'wss://krikbuzz-live.collegesaathi.workers.dev'
        : `${proto}//${window.location.host}`);
    const since = lastSeqRef.current;
    const url = `${wsBase}/ws?matchId=${MATCH_ID}&since=${since}`;

    setConnectionStatus((prev) =>
      prev === 'offline' || reconnectingFromOfflineRef.current ? 'reconnecting' : 'connecting',
    );
    replayBatchCountRef.current = 0;

    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
      if (reconnectingFromOfflineRef.current) {
        // Give a brief window for missed balls to arrive in replay
        setTimeout(() => {
          reconnectingFromOfflineRef.current = false;
          if (replayBatchCountRef.current > 0) {
            setSyncCount(replayBatchCountRef.current);
            setConnectionStatus('synced');
            setTimeout(() => setConnectionStatus('live'), 3500);
          } else {
            setConnectionStatus('live');
          }
        }, 450);
      } else {
        setConnectionStatus('live');
      }
      setIsOfflineSnapshot(false);
    };

    ws.onmessage = (ev) => {
      try {
        const event = JSON.parse(ev.data as string) as WsEvent;
        if (event.type === 'ball') {
          const b = event.ball;
          if (b.seq <= lastSeqRef.current) return;
          lastSeqRef.current = b.seq;
          if (reconnectingFromOfflineRef.current) {
            replayBatchCountRef.current += 1;
          }

          setNewestBallSeq(b.seq);
          setScoreboard(b.scoreboard);
          setBalls((prev) => {
            // If cycle changed, reset visible ball list cleanly to new cycle
            const sameCycle = prev.length === 0 || prev[prev.length - 1].cycle === b.cycle;
            if (!sameCycle) {
              setSummaries([]);
            }
            const base = sameCycle ? prev : [];
            if (base.some((x) => x.seq === b.seq)) return base;
            return [...base, b].slice(-120);
          });

          // Refresh full scorecard facts smoothly
          void refreshMatchState();
        } else if (event.type === 'commentary') {
          setBalls((prev) =>
            prev.map((b) =>
              b.seq === event.seq ? { ...b, commentary: event.commentary } : b,
            ),
          );
        } else if (event.type === 'wicket_alert') {
          const text = `WICKET! ${event.batter} out (${event.wicketType ?? 'out'}) b ${event.bowler} · ${event.score} (${event.overs})`;
          setWicketBanner(text);
          setTimeout(() => setWicketBanner(null), 5000);
          if (wicketAlertsRef.current) {
            void showWicketNotification(event);
          }
        } else if (event.type === 'innings_summary') {
          setSummaries((prev) => {
            const exists = prev.some(
              (s) => s.cycle === event.summary.cycle && s.innings === event.summary.innings,
            );
            return exists ? prev : [...prev, event.summary];
          });
        } else if (event.type === 'chat') {
          setChatMessages((prev) => {
            if (prev.some((m) => m.id === event.message.id)) return prev;
            // Remove matching optimistic entry if present
            const filtered = prev.filter(
              (m) =>
                !(
                  m.optimistic &&
                  m.userId === event.message.userId &&
                  m.text === event.message.text
                ),
            );
            return [...filtered, event.message].slice(-100);
          });
        } else if (event.type === 'leaderboard') {
          setLeaderboard(event.leaderboard);
          void refreshPredictionsRef.current();
        }
      } catch {
        // Ignore malformed packets
      }
    };

    ws.onclose = () => {
      if (wsRef.current === ws) {
        wsRef.current = null;
      }
      if (!disposedRef.current && !simulatingOfflineRef.current) {
        setConnectionStatus('reconnecting');
        reconnectTimerRef.current = window.setTimeout(() => {
          reconnectTimerRef.current = null;
          connectWs();
        }, 1500);
      }
    };
  }, [refreshMatchState]);

  // Browser online/offline listeners for PWA scorecard banner
  useEffect(() => {
    const onOffline = () => {
      setConnectionStatus('offline');
      setIsOfflineSnapshot(true);
    };
    const onOnline = () => {
      setIsOfflineSnapshot(false);
      reconnectingFromOfflineRef.current = true;
      connectWs();
      void refreshMatchState();
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [connectWs, refreshMatchState]);

  const handleSimulateOffline = () => {
    if (simulatingOfflineRef.current) return;
    simulatingOfflineRef.current = true;
    reconnectingFromOfflineRef.current = true;
    setSimulatingOffline(true);
    setOfflineCountdown(10);
    setConnectionStatus('offline');
    wsRef.current?.close();

    let remaining = 10;
    const timer = setInterval(() => {
      remaining -= 1;
      setOfflineCountdown(remaining);
      if (remaining <= 0) {
        clearInterval(timer);
        simulatingOfflineRef.current = false;
        setSimulatingOffline(false);
        connectWs();
      }
    }, 1000);
  };

  const handleToggleWicketAlerts = async () => {
    if (wicketAlertsEnabled) {
      setWicketAlertsEnabled(false);
      return;
    }
    const perm = await requestWicketNotificationPermission();
    if (perm === 'granted') {
      setWicketAlertsEnabled(true);
    } else if (perm === 'denied') {
      setWicketBanner('Notifications blocked in browser settings. Enable notifications to receive wicket alerts.');
      setTimeout(() => setWicketBanner(null), 4000);
    } else {
      setWicketBanner('Browser notifications are not supported in this environment.');
      setTimeout(() => setWicketBanner(null), 4000);
    }
  };

  const handlePredictionSubmit = async (
    innings: number,
    over: number,
    bucket: PredictionBucket,
  ) => {
    setPredictError(null);
    setPredictSubmitting(true);
    try {
      const res = await apiFetch<{ prediction: PredictionRecord }>(
        `/api/matches/${MATCH_ID}/predictions`,
        {
          method: 'POST',
          body: JSON.stringify({ innings, over, bucket }),
        },
      );
      setPredictions((prev) => [res.prediction, ...prev]);
    } catch (err) {
      setPredictError(err instanceof ApiError ? err.message : 'Prediction failed');
    } finally {
      setPredictSubmitting(false);
    }
  };

  const handleSendChat = async (text: string): Promise<boolean> => {
    if (!auth.user) return false;
    setChatError(null);
    setChatSending(true);

    const tempId = -Date.now();
    const optimisticMsg: ChatMessage = {
      id: tempId,
      matchId: MATCH_ID,
      userId: auth.user.id,
      userName: auth.user.name,
      text,
      createdAt: new Date().toISOString(),
      optimistic: true,
    };
    setChatMessages((prev) => [...prev, optimisticMsg]);

    try {
      await apiFetch(`/api/matches/${MATCH_ID}/chat`, {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
      return true;
    } catch (err) {
      // Remove optimistic message on rejection (422 moderation / 429 rate limit)
      setChatMessages((prev) => prev.filter((m) => m.id !== tempId));
      if (err instanceof ApiError) {
        if (err.status === 429) {
          const retrySec =
            Number(err.data.retryAfterSec || err.data.retryAfterHeader) || 10;
          setChatCooldown(retrySec);
        } else {
          setChatError(err.message);
        }
      } else {
        setChatError('Failed to send message');
      }
      return false;
    } finally {
      setChatSending(false);
    }
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = (idx + 1) % TABS.length;
      setActiveTab(TABS[next].id);
      tabRefs.current[next]?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = (idx - 1 + TABS.length) % TABS.length;
      setActiveTab(TABS[prev].id);
      tabRefs.current[prev]?.focus();
    }
  };

  const newestOverBallSeq = useMemo(() => {
    if (!scoreboard || scoreboard.thisOver.length === 0) return null;
    const last = scoreboard.thisOver[scoreboard.thisOver.length - 1];
    return last.seq === newestBallSeq ? last.seq : null;
  }, [scoreboard, newestBallSeq]);

  return (
    <div className="film-grain-canvas relative min-h-screen flex flex-col justify-between">
      {/* Global SVG Ink Distress Filter */}
      <svg className="sr-only" width="0" height="0" aria-hidden="true">
        <defs>
          <filter id="roughEdgesLight">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.035"
              numOctaves="2"
              result="noise"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="noise"
              scale="1.6"
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        </defs>
      </svg>

      {/* Rotated Side Gutter Rails (Desktop) */}
      <aside
        aria-hidden="true"
        className="pointer-events-none fixed left-3 top-1/2 z-20 hidden -translate-y-1/2 xl:block"
      >
        <p
          className="rail-text-left font-fb-stamp text-[11px] font-bold uppercase tracking-[0.26em]"
          style={{ color: 'var(--text-secondary)' }}
        >
          - THE LATEST SCOREBOOK <span className="text-[#f25f36]">•</span> SEQ REPLAY GUARANTEED
        </p>
      </aside>

      <aside
        aria-hidden="true"
        className="pointer-events-none fixed right-3 top-1/2 z-20 hidden -translate-y-1/2 xl:block"
      >
        <p
          className="rail-text-right font-fb-stamp text-[11px] font-bold uppercase tracking-[0.26em]"
          style={{ color: 'var(--text-secondary)' }}
        >
          * ANALOG ZINE <span className="text-[#f25f36]">+</span> REAL-TIME SOCKET OBSESSED
        </p>
      </aside>

      <div>
        <ScoreboardHeader
          scoreboard={scoreboard}
          connectionStatus={connectionStatus}
          syncCount={syncCount}
          simulatingOffline={simulatingOffline}
          offlineCountdown={offlineCountdown}
          onSimulateOffline={handleSimulateOffline}
          wicketAlertsEnabled={wicketAlertsEnabled}
          onToggleWicketAlerts={() => void handleToggleWicketAlerts()}
          darkMode={darkMode}
          onToggleTheme={() => setDarkMode((d) => !d)}
          user={auth.user}
          onOpenAuth={() => setAuthModalOpen(true)}
          onOpenAdmin={() => setAdminDrawerOpen(true)}
          newestOverBallSeq={newestOverBallSeq}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
        />

        {/* Assertive Wicket Alert Toast */}
        <div aria-live="assertive" className="mx-auto max-w-4xl px-3 sm:px-5">
          {wicketBanner && (
            <div className="mt-3 border-l-4 border-[#f25f36] bg-[#f25f36]/15 px-3.5 py-2 text-xs font-bold uppercase tracking-wide text-[#f25f36] fb-panel-enter">
              {wicketBanner}
            </div>
          )}
        </div>

        {/* Navigation Tab Bar */}
        <nav className="mx-auto max-w-4xl px-3 pt-3 sm:px-5" aria-label="Match sections">
          <div
            role="tablist"
            className="grid grid-cols-5 border p-1 gap-1"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            {TABS.map((tab, idx) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`tab-${tab.id}`}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  role="tab"
                  aria-selected={active}
                  aria-controls={`panel-${tab.id}`}
                  tabIndex={active ? 0 : -1}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className={`fb-btn flex items-center justify-center gap-1.5 px-2 py-2.5 text-xs font-bold uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-[#f25f36] ${
                    active
                      ? 'bg-[#f25f36] text-[#1a1a1a]'
                      : 'opacity-75 hover:opacity-100 hover:text-[#f25f36]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Main Content Panel */}
        <main
          id={`panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`tab-${activeTab}`}
          className="mx-auto max-w-4xl px-3 pt-3.5 pb-10 sm:px-5"
        >
          <div key={activeTab} className="fb-panel-enter">
            {activeTab === 'live' && (
              <LiveFeedTab
                balls={balls}
                summaries={summaries}
                loading={loading}
                newestBallSeq={newestBallSeq}
              />
            )}

            {activeTab === 'scorecard' && (
              <ScorecardTab
                facts={facts}
                isOfflineSnapshot={isOfflineSnapshot}
                cachedAt={cachedAt}
              />
            )}

            {activeTab === 'predict' && (
              <PredictTab
                scoreboard={scoreboard}
                user={auth.user}
                predictions={predictions}
                leaderboard={leaderboard}
                submitting={predictSubmitting}
                error={predictError}
                onSubmitPrediction={handlePredictionSubmit}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            )}

            {activeTab === 'chat' && (
              <ChatTab
                messages={chatMessages}
                user={auth.user}
                error={chatError}
                cooldownSec={chatCooldown}
                sending={chatSending}
                onSendMessage={handleSendChat}
                onOpenAuth={() => setAuthModalOpen(true)}
                onClearError={() => setChatError(null)}
              />
            )}

            {activeTab === 'ask' && <AskMatchTab matchId={MATCH_ID} />}
          </div>
        </main>
      </div>

      {/* Torn-Edge Bone-Paper Broadcast Footer */}
      <footer className="torn-top-edge bone-paper border-t border-[#1a1a1a] px-4 pt-8 pb-6 mt-6">
        <div className="mx-auto flex max-w-4xl flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-fb-stamp text-xs font-bold uppercase tracking-[0.2em] text-[#1a1a1a]/70">
              MATCH CENTRE ISSUE / 24-BALL LIVE LOOP
            </p>
            <h2 className="rough-edges font-fb-display text-xl uppercase leading-none text-[#1a1a1a] sm:text-2xl mt-1">
              WHERE PACE MEETS <span className="text-[#f25f36]">PRECISION.</span>
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="fb-underline-cta font-fb-stamp text-xs font-bold uppercase tracking-[0.16em] text-[#1a1a1a]"
            >
              Back To Top
            </button>
            <div className="flex items-center gap-1.5" aria-label="Architecture stack badges">
              {['WS', 'DO', 'AI', 'PWA'].map((tag) => (
                <span
                  key={tag}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#f25f36] font-fb-mono text-[10px] font-bold text-[#1a1a1a]"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>
        </div>
      </footer>

      <AuthModal
        open={authModalOpen}
        user={auth.user}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(token, user) => {
          saveStoredAuth(token, user);
          setAuth({ token, user });
        }}
        onLogout={() => {
          clearStoredAuth();
          setAuth({ token: null, user: null });
          setAdminDrawerOpen(false);
        }}
      />

      <AdminDrawer
        open={adminDrawerOpen && auth.user?.role === 'admin'}
        matchId={MATCH_ID}
        onClose={() => setAdminDrawerOpen(false)}
      />
    </div>
  );
}
