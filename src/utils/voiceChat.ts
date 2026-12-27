export const VOICE_PREFS_KEY = 'pr_voice_prefs_v1';

export type VoiceLang = 'en-IN' | 'en-US' | 'en-GB' | 'hi-IN';

export const VOICE_LANGUAGES: Array<{ code: VoiceLang; label: string; short: string }> = [
  { code: 'en-IN', label: 'English (India)', short: 'EN-IN' },
  { code: 'en-US', label: 'English (US)', short: 'EN-US' },
  { code: 'en-GB', label: 'English (UK)', short: 'EN-GB' },
  { code: 'hi-IN', label: 'Hindi (India)', short: 'HI-IN' },
];

export interface VoicePrefs {
  lang: VoiceLang;
  rate: number;
  voiceURI: string;
  autoSpeak: boolean;
  handsFree: boolean;
}

export const DEFAULT_VOICE_PREFS: VoicePrefs = {
  lang: 'en-IN',
  rate: 1,
  voiceURI: '',
  autoSpeak: false,
  handsFree: true,
};

export function loadVoicePrefs(): VoicePrefs {
  if (typeof window === 'undefined') return DEFAULT_VOICE_PREFS;
  try {
    const raw = window.localStorage.getItem(VOICE_PREFS_KEY);
    if (!raw) return DEFAULT_VOICE_PREFS;
    const parsed = JSON.parse(raw) as Partial<VoicePrefs>;
    const validLang = VOICE_LANGUAGES.some((l) => l.code === parsed.lang)
      ? (parsed.lang as VoiceLang)
      : DEFAULT_VOICE_PREFS.lang;
    const rate =
      typeof parsed.rate === 'number' && parsed.rate >= 0.7 && parsed.rate <= 1.6
        ? parsed.rate
        : DEFAULT_VOICE_PREFS.rate;
    return {
      lang: validLang,
      rate,
      voiceURI: typeof parsed.voiceURI === 'string' ? parsed.voiceURI : '',
      autoSpeak: Boolean(parsed.autoSpeak),
      handsFree: parsed.handsFree !== false,
    };
  } catch {
    return DEFAULT_VOICE_PREFS;
  }
}

export function saveVoicePrefs(prefs: VoicePrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VOICE_PREFS_KEY, JSON.stringify(prefs));
    window.dispatchEvent(new Event('pr-voice-prefs-updated'));
  } catch {
    // Ignore storage quota errors
  }
}

export interface SpeechRecResult {
  isFinal?: boolean;
  0?: { transcript?: string };
}

export interface SpeechRecEvent {
  resultIndex?: number;
  results: ArrayLike<SpeechRecResult>;
}

export interface SpeechRecInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecEvent) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecCtor() !== null;
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
}

export function getSpeechRecCtor(): (new () => SpeechRecInstance) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecInstance;
    webkitSpeechRecognition?: new () => SpeechRecInstance;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function describeSpeechError(code?: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission was blocked. Allow mic access in your browser address bar, or type below.';
    case 'audio-capture':
      return 'No microphone was detected on this device. Connect a mic or type below.';
    case 'no-speech':
      return 'Did not catch that — tap the mic and speak a little closer.';
    case 'network':
      return 'Voice recognition needs an internet connection in Chrome. You can still type offline.';
    case 'aborted':
      return '';
    default:
      return 'Voice capture paused. Tap the mic to try again.';
  }
}

export function getAvailableVoices(): SpeechSynthesisVoice[] {
  if (!isSpeechSynthesisSupported()) return [];
  try {
    return window.speechSynthesis.getVoices();
  } catch {
    return [];
  }
}

export function pickBestVoice(
  voices: SpeechSynthesisVoice[],
  lang: string,
  preferredURI?: string
): SpeechSynthesisVoice | undefined {
  if (voices.length === 0) return undefined;
  if (preferredURI) {
    const exact = voices.find((v) => v.voiceURI === preferredURI);
    if (exact) return exact;
  }

  const target = lang.toLowerCase();
  const base = target.split('-')[0];

  const scoreVoice = (v: SpeechSynthesisVoice): number => {
    const vl = (v.lang || '').toLowerCase();
    let score = 0;
    if (vl === target) score += 100;
    else if (vl.startsWith(base)) score += 60;
    if (/natural|neural|google|enhanced|premium|samantha|rishi|heera|veena|aria/i.test(v.name)) {
      score += 20;
    }
    if (v.localService) score += 5;
    return score;
  };

  const ranked = [...voices].sort((a, b) => scoreVoice(b) - scoreVoice(a));
  return scoreVoice(ranked[0]) > 0 ? ranked[0] : voices[0];
}

/**
 * Strips markdown formatting, code blocks, and URLs so TTS sounds natural instead of reading punctuation.
 */
export function cleanTextForSpeech(input: string, maxChars = 1600): string {
  let text = input || '';
  text = text.replace(/```[\s\S]*?```/g, ' I put the code snippet on your screen. ');
  text = text.replace(/`([^`]+)`/g, '$1');
  text = text.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  text = text.replace(/https?:\/\/\S+/g, '');
  text = text.replace(/^#{1,6}\s+/gm, '');
  text = text.replace(/^>\s?/gm, '');
  text = text.replace(/^\s*[-*•]\s+/gm, '');
  text = text.replace(/\|/g, ', ');
  text = text.replace(/[*_~]{1,3}/g, '');
  text = text.replace(/→|➜|⇒/g, ', then ');
  text = text.replace(/\n{2,}/g, '. ');
  text = text.replace(/\n/g, '. ');
  text = text.replace(/\s*\.\s*\./g, '.');
  text = text.replace(/\s{2,}/g, ' ').trim();

  if (text.length > maxChars) {
    const cut = text.slice(0, maxChars);
    const lastPeriod = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
    text = lastPeriod > maxChars * 0.6 ? cut.slice(0, lastPeriod + 1) : `${cut}...`;
  }
  return text;
}

function splitIntoSpeechChunks(text: string, maxChunkLen = 210): string[] {
  if (text.length <= maxChunkLen) return [text];
  const sentences = text.match(/[^.!?]+[.!?]*/g) || [text];
  const chunks: string[] = [];
  let current = '';

  for (const raw of sentences) {
    const part = raw.trim();
    if (!part) continue;
    if ((current + ' ' + part).trim().length <= maxChunkLen) {
      current = (current + ' ' + part).trim();
    } else {
      if (current) chunks.push(current);
      if (part.length <= maxChunkLen) {
        current = part;
      } else {
        // Hard-wrap very long clauses on spaces so Android Chrome never stalls
        const words = part.split(/\s+/);
        let sub = '';
        for (const w of words) {
          if ((sub + ' ' + w).trim().length <= maxChunkLen) {
            sub = (sub + ' ' + w).trim();
          } else {
            if (sub) chunks.push(sub);
            sub = w;
          }
        }
        current = sub;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

let speechRunId = 0;

export function stopSpeaking(): void {
  speechRunId += 1;
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore cancellation errors
  }
}

export function speakText(params: {
  text: string;
  prefs?: Partial<VoicePrefs>;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: () => void;
}): boolean {
  if (!isSpeechSynthesisSupported()) {
    params.onError?.();
    return false;
  }

  const cleaned = cleanTextForSpeech(params.text);
  if (!cleaned) {
    params.onEnd?.();
    return false;
  }

  const prefs: VoicePrefs = { ...loadVoicePrefs(), ...params.prefs };
  const chunks = splitIntoSpeechChunks(cleaned);
  const runId = ++speechRunId;

  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore
  }

  const voices = getAvailableVoices();
  const chosenVoice = pickBestVoice(voices, prefs.lang, prefs.voiceURI);

  let started = false;

  const speakChunk = (idx: number) => {
    if (runId !== speechRunId) return;
    if (idx >= chunks.length) {
      params.onEnd?.();
      return;
    }

    const utt = new SpeechSynthesisUtterance(chunks[idx]);
    utt.lang = chosenVoice?.lang || prefs.lang;
    utt.rate = prefs.rate;
    utt.pitch = 1;
    if (chosenVoice) utt.voice = chosenVoice;

    utt.onstart = () => {
      if (runId !== speechRunId) return;
      if (!started) {
        started = true;
        params.onStart?.();
      }
    };
    utt.onend = () => {
      if (runId !== speechRunId) return;
      speakChunk(idx + 1);
    };
    utt.onerror = () => {
      if (runId !== speechRunId) return;
      // Treat interrupted/canceled as clean stop rather than error flash
      params.onEnd?.();
    };

    try {
      window.speechSynthesis.speak(utt);
    } catch {
      params.onError?.();
    }
  };

  speakChunk(0);
  return true;
}

export function extractLatestTranscript(ev: SpeechRecEvent): {
  combined: string;
  isFinal: boolean;
} {
  let finalText = '';
  let interimText = '';
  for (let i = 0; i < ev.results.length; i++) {
    const res = ev.results[i];
    const part = res?.[0]?.transcript || '';
    if (res?.isFinal) finalText += part + ' ';
    else interimText += part;
  }
  const combined = `${finalText}${interimText}`.trim();
  const last = ev.results[ev.results.length - 1];
  return { combined, isFinal: Boolean(last?.isFinal) };
}
