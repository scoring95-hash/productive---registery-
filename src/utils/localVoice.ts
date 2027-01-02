// 100% browser-local text-to-speech helper (Web Speech API).
// Zero network requests; works even with Strict Offline Shield enabled.

let speechGeneration = 0;

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function stripMarkdownForSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' code block ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' link ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\|?[\s:|-]+\|[\s:|-]*$/gm, ' ')
    .replace(/\|/g, ', ')
    .replace(/^[-*•>]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/([.!?]),/g, '$1')
    .replace(/,\s*$/g, '')
    .trim();
}

export function truncateForSpeech(text: string, maxLength = 1200): string {
  if (text.length <= maxLength) return text;
  const slice = text.slice(0, maxLength);
  const sentenceEnd = Math.max(
    slice.lastIndexOf('. '),
    slice.lastIndexOf('! '),
    slice.lastIndexOf('? ')
  );
  const wordEnd = slice.lastIndexOf(' ');
  const cut = sentenceEnd > maxLength * 0.6 ? sentenceEnd + 1 : wordEnd;
  return `${slice.slice(0, cut > 0 ? cut : maxLength).trim()} …`;
}

export function stopLocalSpeech(): void {
  speechGeneration += 1;
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore restricted speech APIs
  }
}

export function speakLocalText(
  text: string,
  options?: { rate?: number; onEnd?: () => void }
): boolean {
  if (!isSpeechSynthesisSupported()) return false;
  const clean = truncateForSpeech(stripMarkdownForSpeech(text));
  if (!clean) return false;

  const generation = ++speechGeneration;
  let finished = false;
  const finish = () => {
    if (finished || generation !== speechGeneration) return;
    finished = true;
    options?.onEnd?.();
  };

  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(clean);
    const requestedRate = options?.rate ?? 1.03;
    utter.rate = Number.isFinite(requestedRate)
      ? Math.min(2, Math.max(0.5, requestedRate))
      : 1.03;
    utter.lang = 'en-US';
    utter.onend = finish;
    utter.onerror = finish;
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    finish();
    return false;
  }
}
