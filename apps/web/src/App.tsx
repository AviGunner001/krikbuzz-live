import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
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

const ScorecardTab = lazy(() =>
  import('./components/ScorecardTab').then((m) => ({ default: m.ScorecardTab })),
);
const PredictTab = lazy(() =>
  import('./components/PredictTab').then((m) => ({ default: m.PredictTab })),
);
const ChatTab = lazy(() =>
  import('./components/ChatTab').then((m) => ({ default: m.ChatTab })),
);
const AskMatchTab = lazy(() =>
  import('./components/AskMatchTab').then((m) => ({ default: m.AskMatchTab })),
);
const AuthModal = lazy(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal })),
);
const AdminDrawer = lazy(() =>
  import('./components/AdminDrawer').then((m) => ({ default: m.AdminDrawer })),
);

type TabId = 'live' | 'scorecard' | 'predict' | 'chat' | 'ask';

const TABS: { id: TabId; label: string; icon: typeof Activity }[] = [
  { id: 'live', label: 'Live', icon: Activity },
  { id: 'scorecard', label: 'Scorecard', icon: BarChart3 },
  { id: 'predict', label: 'Predict', icon: Target },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', icon: Sparkles },
];

const MATCH_ID = 'demo';

interface PrefetchBag {
  matches?: Promise<{ matches: MatchOverview[] } | null>;
  balls?: Promise<{ balls: BallEvent[] } | null>;
}

function scheduleIdleWork(fn: () => void) {
  const w = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof w.requestIdleCallback === 'function') {
    w.requestIdleCallback(fn, { timeout: 1000 });
  } else {
    window.setTimeout(fn, 150);
  }
}

function prefetchTabChunk(tab: TabId) {
  if (tab === 'scorecard') void import('./components/ScorecardTab');
  else if (tab === 'predict') void import('./components/PredictTab');
  else if (tab === 'chat') void import('./components/ChatTab');
  else if (tab === 'ask') void import('./components/AskMatchTab');
}

function formatWicketBanner(event: {
  batter: string;
  bowler: string;
  wicketType: string | null;
  score: string;
  overs: string;
}): string {
  if (event.wicketType === 'run_out') {
    return `WICKET! ${event.batter} run out · ${event.score} (${event.overs})`;
  }
  const how =
    event.wicketType === 'bowled'
      ? `b ${event.bowler}`
      : event.wicketType === 'lbw'
        ? `lbw b ${event.bowler}`
        : event.wicketType === 'stumped'
          ? `stumped (${event.bowler})`
          : event.wicketType === 'caught'
            ? `caught (${event.bowler})`
            : `out (${event.bowler})`;
  return `WICKET! ${event.batter} ${how} · ${event.score} (${event.overs})`;
}

export function App() {
  const [darkMode, setDarkMode] = useState(true);
  const [activeTab, setActiveTab] = useState<TabId>('live');
  const activeTabRef = useRef<TabId>('live');
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const [auth, setAuth] = useState<{ token: string | null; user: User | null }>(() =>
    getStoredAuth(),
  );
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [adminDrawerOpen, setAdminDrawerOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [scoreboard, setScoreboard] = useState<ScoreboardSnapshot | null>(null);
  const [facts, setFacts] = useState<MatchFacts | null>(null);
  const [summaries, setSummaries] = useState<InningsSummaryEvent[]>([]);
  const [isOfflineSnapshot, setIsOfflineSnapshot] = useState(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);

  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [syncCount, setSyncCount] = useState(0);
  const [simulatingOffline, setSimulatingOffline] = useState(false);
  const [offlineCountdown, setOfflineCountdown] = useState(0);
  const [newestBallSeq, setNewestBallSeq] = useState<number | null>(null);

  const [wicketAlertsEnabled, setWicketAlertsEnabled] = useState(false);
  const [wicketBanner, setWicketBanner] = useState<string | null>(null);

  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [predictSubmitting, setPredictSubmitting] = useState(false);
  const [predictError, setPredictError] = useState<string | null>(null);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatCooldown, setChatCooldown] = useState(0);
  const [chatSending, setChatSending] = useState(false);

  const lastSeqRef = useRef<number>(0);
  const lastFactsSyncAtRef = useRef<number>(0);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const disposedRef = useRef(false);
  const simulatingOfflineRef = useRef(false);
  const reconnectingFromOfflineRef = useRef(false);
  const replayBatchCountRef = useRef(0);
  const wicketAlertsRef = useRef(false);
  const wicketTimerRef = useRef<number | null>(null);
  const refreshPredictionsRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    wicketAlertsRef.current = wicketAlertsEnabled;
  }, [wicketAlertsEnabled]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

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
      lastFactsSyncAtRef.current = Date.now();
      setScoreboard(demo.scoreboard);
      setFacts(demo.facts);
      setSummaries(demo.inningsSummaries ?? []);
      setIsOfflineSnapshot(false);
      scheduleIdleWork(() => saveScorecardCache(MATCH_ID, demo.facts, demo.scoreboard));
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

  // Keep Scorecard data crisp immediately when opening Scorecard tab
  useEffect(() => {
    if (activeTab === 'scorecard' && Date.now() - lastFactsSyncAtRef.current > 2500) {
      void refreshMatchState();
    }
  }, [activeTab, refreshMatchState]);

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

  useEffect(() => {
    let active = true;
    disposedRef.current = false;

    const loadInitial = async () => {
      setLoading(true);
      try {
        const w = window as unknown as { __KB_PREFETCH__?: PrefetchBag };
        const pre = w.__KB_PREFETCH__;
        delete w.__KB_PREFETCH__;

        const matchesPromise = (pre?.matches ?? Promise.resolve(null)).then(
          (res) => res ?? apiFetch<{ matches: MatchOverview[] }>('/api/matches'),
        );
        const ballsPromise = (pre?.balls ?? Promise.resolve(null)).then(
          (res) =>
            res ?? apiFetch<{ balls: BallEvent[] }>(`/api/matches/${MATCH_ID}/balls?since=0&compact=1`),
        );

        const [matchRes, ballsRes] = await Promise.all([matchesPromise, ballsPromise]);
        if (!active) return;

        const demo = matchRes.matches.find((m) => m.id === MATCH_ID) ?? matchRes.matches[0];
        if (demo) {
          lastFactsSyncAtRef.current = Date.now();
          setScoreboard(demo.scoreboard);
          setFacts(demo.facts);
          setSummaries(demo.inningsSummaries ?? []);
          setIsOfflineSnapshot(false);
          scheduleIdleWork(() => saveScorecardCache(MATCH_ID, demo.facts, demo.scoreboard));
        }

        const initialBalls = ballsRes.balls;
        if (initialBalls.length > 0) {
          const latest = initialBalls[initialBalls.length - 1];
          if (latest.seq > lastSeqRef.current) {
            lastSeqRef.current = latest.seq;
            setBalls(initialBalls.filter((b) => b.cycle === latest.cycle).slice(-120));
          }
        }

        // Hydrate secondary tabs + pre-warm lazy bundles on idle so mobile tab switches have zero delay
        scheduleIdleWork(() => {
          if (!active) return;
          prefetchTabChunk('scorecard');
          prefetchTabChunk('predict');
          prefetchTabChunk('chat');
          prefetchTabChunk('ask');
          void apiFetch<{ messages: ChatMessage[] }>(`/api/matches/${MATCH_ID}/chat`)
            .then((chatRes) => {
              if (active) setChatMessages(chatRes.messages);
            })
            .catch(() => {});
          void refreshPredictions();
        });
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

  useEffect(() => {
    void refreshPredictions();
  }, [refreshPredictions]);

  const connectWs = useCallback(() => {
    if (disposedRef.current || simulatingOfflineRef.current) return;
    if (
      wsRef.current &&
      (wsRef.current.readyState === WebSocket.OPEN ||
        wsRef.current.readyState === WebSocket.CONNECTING)
    ) {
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
      reconnectAttemptsRef.current = 0;
      if (reconnectingFromOfflineRef.current) {
        setTimeout(() => {
          reconnectingFromOfflineRef.current = false;
          if (replayBatchCountRef.current > 0) {
            setSyncCount(replayBatchCountRef.current);
            setConnectionStatus('synced');
            setTimeout(() => setConnectionStatus('live'), 3500);
          } else {
            setConnectionStatus('live');
          }
        }, 100);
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
            const sameCycle = prev.length === 0 || prev[prev.length - 1].cycle === b.cycle;
            if (!sameCycle) {
              setSummaries([]);
            }
            const base = sameCycle ? prev : [];
            if (base.some((x) => x.seq === b.seq)) return base;
            return [...base, b].slice(-120);
          });

          // Throttle heavy full-facts refetch to over ends, scorecard viewing, or >= 12s interval
          const now = Date.now();
          const shouldSyncFacts =
            activeTabRef.current === 'scorecard' ||
            (b.legalBall && b.ballInOver === 6) ||
            now - lastFactsSyncAtRef.current > 12000;
          if (shouldSyncFacts) {
            void refreshMatchState();
          }
        } else if (event.type === 'commentary') {
          setBalls((prev) =>
            prev.map((b) =>
              b.seq === event.seq ? { ...b, commentary: event.commentary } : b,
            ),
          );
        } else if (event.type === 'wicket_alert') {
          setWicketBanner(formatWicketBanner(event));
          if (wicketTimerRef.current !== null) {
            window.clearTimeout(wicketTimerRef.current);
          }
          wicketTimerRef.current = window.setTimeout(() => {
            setWicketBanner(null);
            wicketTimerRef.current = null;
          }, 4000);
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
        const attempt = reconnectAttemptsRef.current;
        reconnectAttemptsRef.current = Math.min(attempt + 1, 5);
        const delayMs = attempt === 0 ? 1500 : Math.min(30000, 1500 * 2 ** attempt);
        reconnectTimerRef.current = window.setTimeout(() => {
          reconnectTimerRef.current = null;
          connectWs();
        }, delayMs);
      }
    };
  }, [refreshMatchState]);

  useEffect(() => {
    const onOffline = () => {
      setConnectionStatus('offline');
      setIsOfflineSnapshot(true);
    };
    const onOnline = () => {
      setIsOfflineSnapshot(false);
      reconnectingFromOfflineRef.current = true;
      reconnectAttemptsRef.current = 0;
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

  const handleOpenAuth = useCallback(() => setAuthModalOpen(true), []);
  const handleOpenAdmin = useCallback(() => setAdminDrawerOpen(true), []);
  const handleToggleTheme = useCallback(() => setDarkMode((d) => !d), []);
  const handleClearChatError = useCallback(() => setChatError(null), []);

  const handleSimulateOffline = useCallback(() => {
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
        reconnectAttemptsRef.current = 0;
        connectWs();
      }
    }, 1000);
  }, [connectWs]);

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

  const latestSeq = balls.length > 0 ? balls[balls.length - 1].seq : undefined;

  return (
    <div id="top" className="film-grain-canvas relative min-h-screen flex flex-col justify-between">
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
          onToggleTheme={handleToggleTheme}
          user={auth.user}
          onOpenAuth={handleOpenAuth}
          onOpenAdmin={handleOpenAdmin}
          newestOverBallSeq={newestOverBallSeq}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          onPrefetchTab={prefetchTabChunk}
          latestSeq={latestSeq}
        />

        {/* Fixed non-shifting Top Wicket Alert Toast */}
        <div aria-live="assertive" className="fixed top-3 inset-x-4 sm:inset-x-auto sm:right-4 sm:top-4 z-50 sm:max-w-sm pointer-events-none">
          {wicketBanner && (
            <div className="pointer-events-auto bone-paper border-2 border-[#1a1a1a] border-l-4 border-l-[#f25f36] px-4 py-2.5 text-xs sm:text-sm font-fb-manic text-[#1a1a1a] shadow-2xl fb-panel-enter flex items-center justify-between gap-3">
              <span>{wicketBanner}</span>
              <button
                type="button"
                aria-label="Dismiss wicket alert"
                onClick={() => setWicketBanner(null)}
                className="shrink-0 px-1.5 py-0.5 text-xs font-fb-stamp text-[#1a1a1a]/70 hover:text-[#f25f36] cursor-pointer"
              >
                ×
              </button>
            </div>
          )}
        </div>

        <div className="mx-auto max-w-[1440px] flex">
          <aside
            className="hidden lg:flex w-12 xl:w-14 shrink-0 items-start justify-center pt-16 border-r select-none"
            style={{ borderColor: 'var(--border-subtle)' }}
            aria-hidden="true"
          >
            <div
              className="sticky top-24 rail-text-left font-fb-manic text-[11px] tracking-[0.25em] whitespace-nowrap"
              style={{ color: 'var(--text-secondary)' }}
            >
              - THE LATEST SCOREBOOK &nbsp;&nbsp; • &nbsp;&nbsp; BALL-BY-BALL LIVE
            </div>
          </aside>

          <div className="flex-1 min-w-0">
            <nav className="px-4 sm:px-8 lg:px-10 pt-5" aria-label="Match sections">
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
                      onMouseEnter={() => prefetchTabChunk(tab.id)}
                      onFocus={() => prefetchTabChunk(tab.id)}
                      onClick={() => setActiveTab(tab.id)}
                      onKeyDown={(e) => handleTabKeyDown(e, idx)}
                      className={`fb-btn flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-1 sm:px-2 py-2 sm:py-2.5 text-[10px] sm:text-xs leading-tight font-fb-stamp tracking-normal sm:tracking-wider focus:outline-none focus:ring-2 focus:ring-[#f25f36] cursor-pointer ${
                        active
                          ? 'bg-[#f25f36] text-[#1a1a1a]'
                          : 'opacity-75 hover:opacity-100 hover:text-[#f25f36]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="whitespace-nowrap">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </nav>

            <main
              id={`panel-${activeTab}`}
              role="tabpanel"
              aria-labelledby={`tab-${activeTab}`}
              className="px-4 sm:px-8 lg:px-10 pt-6 pb-12 min-h-[520px]"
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

                {activeTab !== 'live' && (
                  <Suspense
                    fallback={
                      <div
                        className="min-h-[430px] border p-8 flex items-center justify-center font-fb-manic text-xs"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        LOADING SECTION...
                      </div>
                    }
                  >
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
                        onOpenAuth={handleOpenAuth}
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
                        onOpenAuth={handleOpenAuth}
                        onClearError={handleClearChatError}
                      />
                    )}

                    {activeTab === 'ask' && <AskMatchTab matchId={MATCH_ID} />}
                  </Suspense>
                )}
              </div>
            </main>
          </div>

          <aside
            className="hidden lg:flex w-12 xl:w-14 shrink-0 items-start justify-center pt-16 border-l select-none"
            style={{ borderColor: 'var(--border-subtle)' }}
            aria-hidden="true"
          >
            <div
              className="sticky top-24 rail-text-right font-fb-manic text-[11px] tracking-[0.25em] whitespace-nowrap"
              style={{ color: 'var(--text-secondary)' }}
            >
              * LIVE SCOREBOARD + STADIUM STANDS EDITION
            </div>
          </aside>
        </div>
      </div>

      <footer className="mt-4">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-8 lg:px-14 pb-8 text-center">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="fb-underline-cta font-fb-display text-2xl sm:text-4xl text-[#f25f36] rough-edges cursor-pointer"
          >
            BACK TO LIVE SCOREBOARD
          </button>
        </div>

        <div className="bone-paper torn-top-edge pt-12 pb-8 px-5 sm:px-10 lg:px-16 text-center">
          <div className="mx-auto max-w-4xl space-y-5">
            <p className="font-fb-manic text-base sm:text-xl text-[#f25f36]">
              <span className="strike-hand">MUMBAI × MELBOURNE</span>
            </p>

            <div className="flex flex-wrap justify-center gap-x-6 gap-y-2 font-fb-stamp text-lg sm:text-2xl text-[#1a1a1a]">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onMouseEnter={() => prefetchTabChunk(t.id)}
                  onClick={() => {
                    setActiveTab(t.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="hover:text-[#f25f36] transition-colors cursor-pointer"
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex justify-center gap-3 pt-1" aria-label="Match centre sections">
              {['LIVE', 'OVERS', 'PICK', 'CHAT'].map((tag) => (
                <span
                  key={tag}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#f25f36] font-fb-stamp text-[10px] text-[#faeed9]"
                >
                  {tag}
                </span>
              ))}
            </div>

            <p className="font-fb-manic text-xs sm:text-sm text-[#f25f36]">
              © 2026 KRIKBUZZ LIVE — REAL-TIME CRICKET MATCH CENTRE
            </p>
          </div>
        </div>
      </footer>

      {authModalOpen && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}

      {adminDrawerOpen && auth.user?.role === 'admin' && (
        <Suspense fallback={null}>
          <AdminDrawer
            open={adminDrawerOpen}
            matchId={MATCH_ID}
            onClose={() => setAdminDrawerOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
