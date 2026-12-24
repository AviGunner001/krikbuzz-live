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
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs">
      <aside
        className="fb-drawer-right h-full w-full max-w-xs border-l-2 border-[#f25f36] p-4 flex flex-col gap-4 shadow-2xl"
        style={{ backgroundColor: 'var(--bg-surface)' }}
        role="dialog"
        aria-label="Admin simulator controls"
      >
        <div
          className="flex items-center justify-between border-b pb-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2 font-fb-stamp text-sm font-bold uppercase tracking-[0.14em] text-[#f25f36]">
            <Shield className="h-4 w-4" />
            Admin Match Control
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close admin drawer"
            className="p-1 hover:text-[#f25f36]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2">
          <div
            className="font-fb-stamp text-xs font-bold uppercase tracking-[0.16em]"
            style={{ color: 'var(--text-secondary)' }}
          >
            Inject Live Delivery
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs font-bold">
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ action: 'ball' }, 'Random ball bowled')}
              className="fb-btn col-span-2 flex items-center justify-center gap-1.5 bg-[#f25f36] py-2.5 uppercase tracking-wider text-[#1a1a1a] disabled:opacity-50"
            >
              <Zap className="h-3.5 w-3.5" />
              Bowl Next Ball Now
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ event: 'wicket' }, 'Wicket injected!')}
              className="fb-btn border border-[#f25f36] bg-[#f25f36]/15 py-2 text-[#f25f36] hover:bg-[#f25f36] hover:text-[#1a1a1a]"
            >
              Wicket (W)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ event: 'six' }, 'Six injected!')}
              className="fb-btn bone-paper border border-[#1a1a1a] py-2 text-[#1a1a1a]"
            >
              Six (6)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ event: 'four' }, 'Four injected!')}
              className="fb-btn border py-2 hover:border-[#f25f36]"
              style={{ borderColor: 'var(--border-strong)' }}
            >
              Four (4)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ event: 'wide' }, 'Wide injected!')}
              className="fb-btn border border-dashed border-[#f25f36]/75 py-2"
            >
              Wide (Wd)
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <div
            className="font-fb-stamp text-xs font-bold uppercase tracking-[0.16em]"
            style={{ color: 'var(--text-secondary)' }}
          >
            Simulator Pace
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ action: 'pause' }, 'Simulator paused')}
              className="fb-btn flex items-center justify-center gap-1 border py-2 hover:border-[#f25f36]"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <Pause className="h-3.5 w-3.5" />
              Pause
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ action: 'resume' }, 'Simulator resumed')}
              className="fb-btn flex items-center justify-center gap-1 border py-2 hover:border-[#f25f36]"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <Play className="h-3.5 w-3.5" />
              Resume
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ action: 'speed', intervalMs: 1000 }, 'Speed set to 1.0s')}
              className="fb-btn flex items-center justify-center gap-1 border py-2 font-fb-mono tabular-nums hover:border-[#f25f36]"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <FastForward className="h-3.5 w-3.5" />
              1.0s / ball
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void trigger({ action: 'speed', intervalMs: 2500 }, 'Speed set to 2.5s')}
              className="fb-btn flex items-center justify-center gap-1 border py-2 font-fb-mono tabular-nums hover:border-[#f25f36]"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              2.5s / ball
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="bone-paper border-l-4 border-[#f25f36] px-3 py-2 text-xs font-bold text-[#1a1a1a]">
            {statusMsg}
          </div>
        )}
      </aside>
    </div>
  );
}
