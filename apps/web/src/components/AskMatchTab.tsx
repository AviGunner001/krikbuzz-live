import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Mic, MicOff, Send, Sparkles, Volume2 } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';

interface QaEntry {
  id: string;
  question: string;
  answer: string;
  pending?: boolean;
}

const SUGGESTED_CHIPS = [
  'Top scorer?',
  'Best economy?',
  'Last over runs?',
  'Who won the toss?',
  'Current partnership?',
  'Fall of wickets?',
];

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function AskMatchTab({ matchId }: { matchId: string }) {
  const [question, setQuestion] = useState('');
  const [entries, setEntries] = useState<QaEntry[]>([]);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Voice Ask the Match state
  const speechSupported = Boolean(getSpeechRecognitionCtor());
  const [listening, setListening] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceUnsupportedMsg, setVoiceUnsupportedMsg] = useState<string | null>(null);
  const [speakReplies, setSpeakReplies] = useState(true);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const submitQuestion = async (rawQ: string) => {
    const q = rawQ.trim();
    if (!q || asking) return;
    setError(null);
    setAsking(true);
    const id = `${Date.now()}-${Math.random()}`;
    setEntries((prev) => [...prev, { id, question: q, answer: '', pending: true }]);

    try {
      const res = await apiFetch<{ answer: string }>(`/api/matches/${matchId}/ask`, {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });
      setEntries((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, answer: res.answer, pending: false } : item,
        ),
      );
      if (speakReplies && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(res.answer);
          utter.rate = 1.05;
          window.speechSynthesis.speak(utter);
        } catch {
          // Ignore speech synthesis errors
        }
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to answer right now.';
      setError(msg);
      setEntries((prev) => prev.filter((item) => item.id !== id));
    } finally {
      setAsking(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const q = question;
    setQuestion('');
    void submitQuestion(q);
  };

  const toggleVoice = () => {
    if (!speechSupported) {
      setVoiceUnsupportedMsg(
        'Voice input requires Web Speech API (available in Chrome, Edge, or Safari). Type or tap a quick chip below.',
      );
      return;
    }

    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    setVoiceUnsupportedMsg(null);
    setError(null);
    setVoiceTranscript('');

    const rec = new Ctor();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = 'en-US';

    let finalText = '';
    rec.onresult = (event) => {
      let interim = '';
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript ?? '';
        if (res.isFinal) {
          finalText += transcript;
        } else {
          interim += transcript;
        }
      }
      const combined = (finalText || interim).trim();
      setVoiceTranscript(combined);
      setQuestion(combined);
    };

    rec.onerror = (ev) => {
      setListening(false);
      if (ev.error === 'not-allowed') {
        setError('Microphone permission denied. Allow mic access or type your question.');
      } else if (ev.error !== 'no-speech') {
        setError(`Voice recognition error: ${ev.error}`);
      }
    };

    rec.onend = () => {
      setListening(false);
      const captured = finalText.trim();
      if (captured) {
        setQuestion('');
        setVoiceTranscript('');
        void submitQuestion(captured);
      }
    };

    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  return (
    <div className="space-y-3">
      <div
        className="rounded-xl border p-3.5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-bold">Ask the Match (Grounded AI)</h2>
          </div>
          <button
            type="button"
            onClick={() => setSpeakReplies((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
              speakReplies ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400' : 'opacity-65'
            }`}
            style={!speakReplies ? { borderColor: 'var(--border-subtle)' } : undefined}
            title="Toggle spoken voice answers"
          >
            <Volume2 className="h-3.5 w-3.5" />
            Voice Reply
          </button>
        </div>

        <p className="text-xs mb-3" style={{ color: 'var(--text-secondary)' }}>
          Answers are strictly computed from verified ball-by-ball facts. Unrecorded info (like weather or player age) is safely refused.
        </p>

        {/* Suggested 1-Tap Chips */}
        <div className="flex flex-wrap gap-1.5 mb-3">
          {SUGGESTED_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={asking}
              onClick={() => void submitQuestion(chip)}
              className="rounded-full border px-2.5 py-1 text-xs font-medium transition hover:border-emerald-500/50 hover:text-emerald-300 disabled:opacity-50"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              {chip}
            </button>
          ))}
        </div>

        {voiceUnsupportedMsg && (
          <div className="mb-2.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs text-amber-300">
            {voiceUnsupportedMsg}
          </div>
        )}

        {listening && (
          <div className="mb-2.5 flex items-center justify-between rounded-lg border border-emerald-500/45 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-300">
            <span className="flex items-center gap-2 font-medium">
              <span className="h-2 w-2 rounded-full bg-rose-400 animate-pulse" />
              Listening... {voiceTranscript ? `"${voiceTranscript}"` : 'Speak your match question'}
            </span>
          </div>
        )}

        {error && (
          <div className="mb-2.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        )}

        {/* Composer + Mic Button */}
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleVoice}
            aria-label={listening ? 'Stop voice input' : 'Ask with voice'}
            title={speechSupported ? 'Ask the Match by voice' : 'Voice unsupported in this browser'}
            className={`rounded-lg border p-2.5 transition ${
              listening
                ? 'border-rose-500 bg-rose-500/20 text-rose-400'
                : 'hover:border-emerald-500/50'
            }`}
            style={
              !listening
                ? { backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }
                : undefined
            }
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>

          <input
            type="text"
            aria-label="Ask a question about the match"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about batters, bowlers, overs, or toss..."
            className="flex-1 rounded-lg border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
          />

          <button
            type="submit"
            disabled={asking || !question.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-45"
          >
            <Send className="h-3.5 w-3.5" />
            Ask
          </button>
        </form>
      </div>

      {/* Q&A Transcript */}
      <div className="space-y-2.5">
        {[...entries].reverse().map((item) => (
          <div
            key={item.id}
            className="rounded-xl border p-3.5 space-y-2"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="text-xs font-semibold text-emerald-400">Q: {item.question}</div>
            {item.pending ? (
              <div className="h-4 w-2/3 rounded bg-slate-700/40 animate-pulse" />
            ) : (
              <p className="text-sm leading-relaxed">{item.answer}</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
