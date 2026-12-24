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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div
        className="fb-modal-enter bone-paper w-full max-w-sm border-2 border-[#f25f36] p-5 shadow-2xl text-[#1a1a1a]"
        role="dialog"
        aria-modal="true"
        aria-label="Account authentication"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[#1a1a1a]/25">
          <h2 className="font-fb-display text-base uppercase">
            {user ? 'Your Account' : mode === 'login' ? 'Sign In to Krikbuzz' : 'Create Fan Account'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1 hover:text-[#f25f36] transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {user ? (
          <div className="mt-4 space-y-4 text-sm">
            <div className="border border-[#1a1a1a]/25 bg-white/60 p-3.5 space-y-1">
              <div className="font-bold">{user.name}</div>
              <div className="text-xs opacity-75">{user.email}</div>
              <div className="pt-1">
                <span className="bg-[#f25f36] px-2 py-0.5 font-fb-mono text-[11px] font-bold uppercase text-[#1a1a1a]">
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
              className="fb-btn flex w-full items-center justify-center gap-2 border-2 border-[#1a1a1a] bg-[#1a1a1a] py-2 text-xs font-bold uppercase tracking-wider text-[#faeed9] hover:bg-[#f25f36] hover:border-[#f25f36] hover:text-[#1a1a1a]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
            {error && (
              <div className="border-l-4 border-rose-700 bg-rose-600/15 px-3 py-2 text-xs font-bold text-rose-900">
                {error}
              </div>
            )}

            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-bold uppercase tracking-wide mb-1 opacity-80">
                  Display Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="ViratFan99"
                  className="w-full border-2 border-[#1a1a1a]/25 bg-white/80 px-3 py-2 text-sm text-[#1a1a1a] focus:border-[#f25f36] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-bold uppercase tracking-wide mb-1 opacity-80">
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="fan@krikbuzz.live"
                className="w-full border-2 border-[#1a1a1a]/25 bg-white/80 px-3 py-2 text-sm text-[#1a1a1a] focus:border-[#f25f36] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-bold uppercase tracking-wide mb-1 opacity-80">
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
                className="w-full border-2 border-[#1a1a1a]/25 bg-white/80 px-3 py-2 text-sm text-[#1a1a1a] focus:border-[#f25f36] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="fb-btn w-full bg-[#f25f36] py-2.5 text-sm font-extrabold uppercase tracking-wider text-[#1a1a1a] disabled:opacity-50"
            >
              {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
            </button>

            <div className="pt-1 text-center text-xs">
              {mode === 'login' ? (
                <>
                  New here?{' '}
                  <button
                    type="button"
                    onClick={() => setMode('signup')}
                    className="fb-underline-cta font-bold text-[#1a1a1a]"
                  >
                    Create fan account
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="fb-underline-cta font-bold text-[#1a1a1a]"
                  >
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
