import { useEffect, useState } from 'react';
import { FastForward, Pause, Play, Shield, X, Zap } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';

interface AdminDrawerProps {
  open: boolean;
  matchId: string;
  onClose: () => void;
}

export function AdminDrawer({ open, matchId, onClose }: AdminDrawerProps) {
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const trigger = async (payload: Record<string, unknown>, label: string) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await apiFetch(`/api/matches/${matchId}/simulate`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setStatusMsg(label);
    } catch (err) {
      setStatusMsg(err instanceof ApiError ? err.message : 'Admin action failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs">
      <aside
        className="h-full w-full max-w-xs border-l p-4 flex flex-col gap-4 shadow-2xl"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        role="dialog"
        aria-label="Admin simulator controls"
      >
        <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
            <Shield className="h-4 w-4" />
            Admin Match Control
          </div>
          <button type="button" onClick={onClose} aria-label="Close admin drawer" className="rounded p-1 hover:opacity-75">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
            Inject Live Delivery
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ action: 'ball' }, 'Random ball bowled')}
              className="col-span-2 flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 py-2.5 font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <Zap className="h-3.5 w-3.5" />
              Bowl Next Ball Now
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ event: 'wicket' }, 'Wicket injected!')}
              className="rounded-lg border border-rose-500/40 bg-rose-500/15 py-2 text-rose-300 hover:bg-rose-500/25"
            >
              Wicket (W)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ event: 'six' }, 'Six injected!')}
              className="rounded-lg border border-amber-500/40 bg-amber-500/15 py-2 text-amber-300 hover:bg-amber-500/25"
            >
              Six (6)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ event: 'four' }, 'Four injected!')}
              className="rounded-lg border border-sky-500/40 bg-sky-500/15 py-2 text-sky-300 hover:bg-sky-500/25"
            >
              Four (4)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ event: 'wide' }, 'Wide injected!')}
              className="rounded-lg border border-violet-500/40 bg-violet-500/15 py-2 text-violet-300 hover:bg-violet-500/25"
            >
              Wide (Wd)
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
            Simulator Pace
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ action: 'pause' }, 'Simulator paused')}
              className="flex items-center justify-center gap-1 rounded-lg border py-2"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <Pause className="h-3.5 w-3.5" />
              Pause
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ action: 'resume' }, 'Simulator resumed')}
              className="flex items-center justify-center gap-1 rounded-lg border py-2"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <Play className="h-3.5 w-3.5" />
              Resume
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ action: 'speed', intervalMs: 1000 }, 'Speed set to 1.0s')}
              className="flex items-center justify-center gap-1 rounded-lg border py-2 tabular-nums"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <FastForward className="h-3.5 w-3.5" />
              1.0s / ball
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ action: 'speed', intervalMs: 2500 }, 'Speed set to 2.5s')}
              className="flex items-center justify-center gap-1 rounded-lg border py-2 tabular-nums"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              2.5s / ball
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-300">
            {statusMsg}
          </div>
        )}
      </aside>
    </div>
  );
}
