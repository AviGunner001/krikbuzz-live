import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, ArrowDown } from 'lucide-react';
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
    <div className="border-2 border-[var(--border-subtle)] bg-[#111010] text-[#faeed9] p-5 sm:p-8 flex flex-col justify-between min-h-[480px]">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/15">
        <h2 className="font-fb-display text-2xl sm:text-3xl text-[#f25f36] rough-edges">
          FAN STANDS CHAT
        </h2>
        <span className="text-xs font-fb-manic text-[#faeed9]/70">
          5 MSGS / 10S • AI 422 GUARD
        </span>
      </div>

      {/* Chat Stream */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="relative flex-1 max-h-[340px] overflow-y-auto py-4 space-y-2.5 pr-1"
      >
        {messages.length === 0 ? (
          <div className="py-12 text-center text-xs font-fb-manic text-[#faeed9]/65">
            NO MESSAGES YET. START THE STADIUM BANTER!
          </div>
        ) : (
          messages.map((m) => {
            const isMine = user?.id === m.userId;
            return (
              <div
                key={m.id}
                className={`p-3 bg-[#1a1817] border-l-2 ${
                  isMine ? 'border-[#f25f36]' : 'border-[#faeed9]/40'
                } ${m.optimistic ? 'opacity-65' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-fb-stamp text-xs text-[#f25f36]">
                    {m.userName.toUpperCase()}
                  </span>
                  <span className="font-fb-mono text-[10px] text-[#faeed9]/55 tabular-nums">
                    {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <p className="text-[#faeed9] mt-0.5 text-sm leading-snug break-words">{m.text}</p>
              </div>
            );
          })
        )}

        {pausedScroll && (
          <button
            type="button"
            onClick={jumpToLatest}
            className="bone-paper sticky bottom-2 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 border-2 border-[#1a1a1a] px-3 py-1 font-fb-stamp text-xs text-[#1a1a1a] shadow-lg cursor-pointer"
          >
            <ArrowDown className="h-3.5 w-3.5 text-[#f25f36]" />
            NEW MESSAGES
          </button>
        )}
      </div>

      {/* Inline Moderation / Rate Limit Feedback */}
      {(error || cooldownSec > 0) && (
        <div className="mb-3 flex items-center justify-between gap-2 border-l-4 border-[#f25f36] bg-[#f25f36]/15 px-3 py-2 text-xs font-fb-manic text-[#f25f36]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              {cooldownSec > 0
                ? `HTTP 429: RATE LIMIT ACTIVE — RETRY IN ${cooldownSec}S.`
                : error}
            </span>
          </div>
          {error && cooldownSec === 0 && (
            <button type="button" onClick={onClearError} className="underline cursor-pointer">
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* Composer */}
      <form onSubmit={(e) => void handleSubmit(e)} className="pt-2 space-y-2 border-t border-white/10">
        <div className="flex gap-2">
          <input
            type="text"
            aria-label="Fan chat message"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              user
                ? 'Cheer, react, or call the next ball...'
                : 'Sign in to join fan stands chat...'
            }
            disabled={cooldownSec > 0}
            maxLength={400}
            className="flex-1 min-w-0 bg-[#0b0a0a] border-2 border-[#faeed9]/30 px-3.5 py-2.5 text-sm text-[#faeed9] placeholder:text-[#faeed9]/45 focus:outline-none focus:border-[#f25f36] disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={cooldownSec > 0 || sending || (Boolean(user) && !text.trim())}
            className="fb-btn px-5 py-2.5 bg-[#f25f36] text-[#1a1a1a] font-fb-stamp text-sm hover:bg-[#faeed9] disabled:opacity-45 tabular-nums cursor-pointer"
          >
            {cooldownSec > 0 ? `${cooldownSec}S` : user ? 'SEND' : 'SIGN IN'}
          </button>
        </div>
        <p className="text-[11px] font-fb-manic text-[#faeed9]/60">
          REALTIME ROOM: DEMO MATCH • STRICT MODERATION ACTIVE
        </p>
      </form>
    </div>
  );
}
