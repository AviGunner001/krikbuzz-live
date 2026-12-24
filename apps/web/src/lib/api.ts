import type { MatchFacts, ScoreboardSnapshot, User } from '../types';

const TOKEN_KEY = 'krikbuzz:token';
const USER_KEY = 'krikbuzz:user';
const SCORECARD_CACHE_PREFIX = 'krikbuzz:scorecard:';

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;

  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export function getStoredAuth(): { token: string | null; user: User | null } {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const rawUser = localStorage.getItem(USER_KEY);
    const user = rawUser ? (JSON.parse(rawUser) as User) : null;
    return { token, user };
  } catch {
    return { token: null, user: null };
  }
}

export function saveStoredAuth(token: string, user: User): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearStoredAuth(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export interface CachedScorecard {
  facts: MatchFacts;
  scoreboard: ScoreboardSnapshot;
  cachedAt: string;
}

export function saveScorecardCache(matchId: string, facts: MatchFacts, scoreboard: ScoreboardSnapshot): void {
  try {
    const payload: CachedScorecard = {
      facts,
      scoreboard,
      cachedAt: new Date().toISOString(),
    };
    localStorage.setItem(`${SCORECARD_CACHE_PREFIX}${matchId}`, JSON.stringify(payload));
  } catch {
    // Ignore quota errors
  }
}

export function loadScorecardCache(matchId: string): CachedScorecard | null {
  try {
    const raw = localStorage.getItem(`${SCORECARD_CACHE_PREFIX}${matchId}`);
    return raw ? (JSON.parse(raw) as CachedScorecard) : null;
  } catch {
    return null;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = options.token ?? getStoredAuth().token;
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg =
      (typeof data.reason === 'string' && data.reason) ||
      (typeof data.error === 'string' && data.error) ||
      `Request failed (${res.status})`;
    const retryAfter = res.headers.get('Retry-After');
    if (retryAfter) {
      data.retryAfterHeader = Number(retryAfter);
    }
    throw new ApiError(res.status, msg, data);
  }
  return data as T;
}
