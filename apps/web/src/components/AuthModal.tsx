import { useEffect, useState, type FormEvent } from 'react';
import { LogOut, X } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import type { User } from '../types';

interface AuthModalProps {
  open: boolean;
  user: User | null;
  onClose: () => void;
  onSuccess: (token: string, user: User) => void;
  onLogout: () => void;
}

export function AuthModal({ open, user, onClose, onSuccess, onLogout }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const path = mode === 'login' ? '/api/auth/login' : '/api/auth/signup';
      const body =
        mode === 'login' ? { email, password } : { email, password, name };
      const res = await apiFetch<{ token: string; user: User }>(path, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      onSuccess(res.token, res.user);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div
        className="w-full max-w-sm rounded-2xl border p-5 shadow-2xl"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        role="dialog"
        aria-modal="true"
        aria-label="Account authentication"
      >
        <div className="flex items-center justify-between pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <h2 className="text-base font-bold">
            {user ? 'Your Account' : mode === 'login' ? 'Sign In to Krikbuzz' : 'Create Fan Account'}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close modal" className="rounded-md p-1 hover:opacity-75">
            <X className="h-4 w-4" />
          </button>
        </div>

        {user ? (
          <div className="mt-4 space-y-4 text-sm">
            <div className="rounded-xl border p-3.5 space-y-1" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
              <div className="font-bold">{user.name}</div>
              <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>{user.email}</div>
              <div className="pt-1">
                <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold uppercase text-emerald-400">
                  {user.role}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onLogout();
                onClose();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/15 py-2 text-xs font-bold text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
            {error && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-300">
                {error}
              </div>
            )}

            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                  Display Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="ViratFan99"
                  className="w-full rounded-lg border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="fan@krikbuzz.live"
                className="w-full rounded-lg border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 6 characters"
                className="w-full rounded-lg border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-emerald-500 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
            </button>

            <div className="pt-1 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
              {mode === 'login' ? (
                <>
                  New here?{' '}
                  <button type="button" onClick={() => setMode('signup')} className="font-semibold text-emerald-400 hover:underline">
                    Create fan account
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{' '}
                  <button type="button" onClick={() => setMode('login')} className="font-semibold text-emerald-400 hover:underline">
                    Sign in
                  </button>
                </>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
