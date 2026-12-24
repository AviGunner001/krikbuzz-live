import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, ArrowDown, Send } from 'lucide-react';
import type { ChatMessage, User } from '../types';

interface ChatTabProps {
  messages: ChatMessage[];
  user: User | null;
  error: string | null;
  cooldownSec: number;
  sending: boolean;
  onSendMessage: (text: string) => Promise<boolean>;
  onOpenAuth: () => void;
  onClearError: () => void;
}

export function ChatTab({
  messages,
  user,
  error,
  cooldownSec,
  sending,
  onSendMessage,
  onOpenAuth,
  onClearError,
}: ChatTabProps) {
  const [text, setText] = useState('');
  const [pausedScroll, setPausedScroll] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || pausedScroll) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, pausedScroll]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    setPausedScroll(!nearBottom);
  };

  const jumpToLatest = () => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    setPausedScroll(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed || cooldownSec > 0 || sending) return;
    const ok = await onSendMessage(trimmed);
    if (ok) setText('');
  };

  return (
    <div
      className="flex flex-col rounded-xl border overflow-hidden"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', height: '460px' }}
    >
      <div
        className="flex items-center justify-between border-b px-3.5 py-2 text-xs"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <span className="font-bold uppercase tracking-wider">Live Fan Chat</span>
        <span style={{ color: 'var(--text-secondary)' }}>AI Moderated · 5 msgs / 10s</span>
      </div>

      {/* Chat Stream */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="relative flex-1 overflow-y-auto p-3 space-y-2"
      >
        {messages.length === 0 ? (
          <div className="py-12 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
            No messages yet. Start the stadium banter!
          </div>
        ) : (
          messages.map((m) => {
            const isMine = user?.id === m.userId;
            return (
              <div
                key={m.id}
                className={`rounded-lg border px-3 py-2 text-xs ${
                  isMine ? 'border-emerald-500/35 bg-emerald-500/10' : ''
                } ${m.optimistic ? 'opacity-70' : ''}`}
                style={
                  !isMine
                    ? { backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }
                    : undefined
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-emerald-400">{m.userName}</span>
                  <span className="text-[10px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <p className="mt-0.5 text-sm leading-snug break-words">{m.text}</p>
              </div>
            );
          })
        )}

        {pausedScroll && (
          <button
            type="button"
            onClick={jumpToLatest}
            className="sticky bottom-2 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 rounded-full border border-emerald-500/50 bg-slate-900/95 px-3 py-1 text-xs font-semibold text-emerald-300 shadow-lg"
          >
            <ArrowDown className="h-3.5 w-3.5" />
            New messages
          </button>
        )}
      </div>

      {/* Inline Moderation / Rate Limit Banner */}
      {(error || cooldownSec > 0) && (
        <div className="flex items-center justify-between gap-2 border-t border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-300">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              {cooldownSec > 0
                ? `Slow down! Rate limit active — try again in ${cooldownSec}s.`
                : error}
            </span>
          </div>
          {error && cooldownSec === 0 && (
            <button type="button" onClick={onClearError} className="underline">
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex items-center gap-2 border-t p-2.5"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <input
          type="text"
          aria-label="Fan chat message"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={user ? 'Cheer, react, or call the next ball...' : 'Sign in to join fan chat...'}
          disabled={cooldownSec > 0}
          maxLength={400}
          className="flex-1 rounded-lg border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none disabled:opacity-50"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        />
        <button
          type="submit"
          disabled={cooldownSec > 0 || sending || (Boolean(user) && !text.trim())}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-45 tabular-nums"
        >
          <Send className="h-3.5 w-3.5" />
          {cooldownSec > 0 ? `${cooldownSec}s` : user ? 'Send' : 'Sign In'}
        </button>
      </form>
    </div>
  );
}
