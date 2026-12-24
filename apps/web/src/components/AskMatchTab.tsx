import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Mic, MicOff, Volume2 } from 'lucide-react';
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
    <div className="space-y-5">
      <section className="bone-paper torn-card-mask p-6 sm:p-8 flex flex-col justify-between">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b-2 border-[#1a1a1a]/20">
            <h2 className="font-fb-display text-2xl sm:text-3xl text-[#1a1a1a]">
              ASK THE MATCH AI
            </h2>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 bg-[#f25f36] text-[#1a1a1a] font-fb-stamp text-xs">
                STRICT FACT GROUNDING
              </span>
              <button
                type="button"
                onClick={() => setSpeakReplies((v) => !v)}
                className={`fb-btn inline-flex items-center gap-1 border border-[#1a1a1a] px-2 py-0.5 text-[11px] font-fb-stamp cursor-pointer ${
                  speakReplies ? 'bg-[#1a1a1a] text-[#faeed9]' : 'text-[#1a1a1a]/75'
                }`}
                title="Toggle spoken voice answers"
              >
                <Volume2 className="h-3.5 w-3.5" />
                VOICE REPLY
              </button>
            </div>
          </div>

          <p className="mt-3 text-xs sm:text-sm text-[#1a1a1a]/80">
            Answers computed strictly from verified{' '}
            <code className="px-1 bg-[#1a1a1a] text-[#faeed9] text-xs font-fb-mono">
              MatchFacts
            </code>{' '}
            data. External or unrecorded questions (player age, weather, future winners) are safely refused.
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            {SUGGESTED_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={asking}
                onClick={() => void submitQuestion(chip)}
                className="fb-btn px-3 py-1.5 bg-[#1a1a1a] text-[#faeed9] font-fb-stamp text-xs hover:bg-[#f25f36] hover:text-[#1a1a1a] disabled:opacity-50 cursor-pointer"
              >
                {chip.toUpperCase()}
              </button>
            ))}
          </div>

          {voiceUnsupportedMsg && (
            <div className="mt-3 border-l-4 border-[#1a1a1a] bg-[#1a1a1a]/10 px-3 py-2 text-xs font-medium text-[#1a1a1a]">
              {voiceUnsupportedMsg}
            </div>
          )}

          {listening && (
            <div className="mt-3 flex items-center justify-between border-2 border-[#f25f36] bg-[#f25f36]/15 px-3 py-2 text-xs font-bold text-[#1a1a1a]">
              <span className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[#f25f36] animate-pulse" />
                Listening... {voiceTranscript ? `"${voiceTranscript}"` : 'Speak your match question'}
              </span>
            </div>
          )}

          {error && (
            <div className="mt-3 border-l-4 border-rose-700 bg-rose-600/15 px-3 py-2 text-xs font-bold text-rose-900">
              {error}
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-5 flex items-center gap-2">
          <button
            type="button"
            onClick={toggleVoice}
            aria-label={listening ? 'Stop voice input' : 'Ask with voice'}
            title={speechSupported ? 'Ask the Match by voice' : 'Voice unsupported in this browser'}
            className={`fb-btn border-2 border-[#1a1a1a] p-2.5 cursor-pointer ${
              listening ? 'bg-[#f25f36] text-[#1a1a1a]' : 'bg-white/75 text-[#1a1a1a] hover:bg-[#f25f36]'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>

          <input
            type="text"
            aria-label="Ask a question about the match"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about batters, bowlers, overs, or toss..."
            className="flex-1 min-w-0 bg-white/85 border-2 border-[#1a1a1a] px-3 py-2 text-sm text-[#1a1a1a] placeholder:text-[#1a1a1a]/50 focus:outline-none focus:border-[#f25f36]"
          />

          <button
            type="submit"
            disabled={asking || !question.trim()}
            className="fb-btn px-4 py-2.5 bg-[#1a1a1a] text-[#faeed9] font-fb-stamp text-sm hover:bg-[#f25f36] hover:text-[#1a1a1a] disabled:opacity-45 cursor-pointer"
          >
            ASK
          </button>
        </form>
      </section>

      {/* Grounded Match Analyst Ledger */}
      <div className="space-y-3">
        {entries.length === 0 ? (
          <div className="p-4 bg-[#1a1a1a] text-[#faeed9] text-xs sm:text-sm border-l-4 border-[#f25f36]">
            <span className="block font-fb-manic text-xs text-[#f25f36] mb-1">MATCH ANALYST</span>
            Tap any quick stamp above or ask a question about the live scorecard.
          </div>
        ) : (
          [...entries].reverse().map((item) => (
            <div
              key={item.id}
              className="fb-panel-enter p-4 bg-[#1a1a1a] text-[#faeed9] text-sm leading-relaxed border-l-4 border-[#f25f36] space-y-1.5"
            >
              <span className="block font-fb-manic text-xs text-[#f25f36]">
                MATCH ANALYST • Q: {item.question}
              </span>
              {item.pending ? (
                <div className="h-4 w-2/3 bg-[#f25f36]/25 animate-pulse" />
              ) : (
                <p>{item.answer}</p>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
