import { vaultGetItem, vaultSetItem } from './privacyCrypto';

export interface NotebookCitation {
  index: number;
  sourceId: string;
  sourceTitle: string;
  excerpt: string;
}

export interface NotebookSourceItem {
  id: string;
  title: string;
  kind: 'youtube' | 'workspace' | 'note';
  content: string;
  meta?: string;
  subject?: string;
}

export interface LocalCustomNote {
  id: string;
  title: string;
  subject: string;
  content: string;
  createdAt: string;
  updatedAt?: string;
  pinned?: boolean;
}

export const LOCAL_NOTES_KEY = 'productive_registry_local_notes_v1';

export function loadLocalCustomNotes(): LocalCustomNote[] {
  try {
    const raw = vaultGetItem(LOCAL_NOTES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (n): n is LocalCustomNote =>
        Boolean(n) &&
        typeof n.id === 'string' &&
        typeof n.title === 'string' &&
        typeof n.content === 'string'
    );
  } catch {
    return [];
  }
}

export function saveLocalCustomNotes(notes: LocalCustomNote[]): void {
  try {
    vaultSetItem(LOCAL_NOTES_KEY, JSON.stringify(notes.slice(0, 50)));
  } catch {
    // Non-fatal quota limit
  }
}

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'at', 'by', 'for',
  'with', 'about', 'against', 'between', 'into', 'through', 'during', 'before', 'after',
  'above', 'below', 'to', 'from', 'up', 'down', 'in', 'out', 'on', 'off', 'over', 'under',
  'again', 'further', 'once', 'here', 'there', 'where', 'why', 'how', 'all', 'any', 'both',
  'each', 'few', 'more', 'most', 'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own',
  'same', 'so', 'than', 'too', 'very', 's', 't', 'can', 'will', 'just', 'don', 'should',
  'now', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had',
  'do', 'does', 'did', 'of', 'this', 'that', 'these', 'those', 'it', 'its', 'they', 'them',
  'their', 'we', 'our', 'you', 'your', 'i', 'me', 'my', 'he', 'him', 'his', 'she', 'her',
  'what', 'which', 'who', 'whom', 'as', 'also', 'always', 'may', 'might', 'must', 'could',
  'would', 'like', 'one', 'two', 'three', 'first', 'second', 'third', 'using', 'used',
  'make', 'makes', 'made', 'well', 'keep', 'get', 'give', 'take', 'every',
]);

export interface ScoredSentence {
  sourceIndex: number; // 1-based among checked sources
  sourceId: string;
  sourceTitle: string;
  sourceSubject?: string;
  text: string;
  score: number;
}

export interface GroundedAnswer {
  text: string;
  citations: NotebookCitation[];
  matched: boolean;
}

export interface GeneratedFlashcard {
  id: string;
  question: string;
  answer: string;
  sourceTitle: string;
  sourceSubject?: string;
}

export interface GeneratedFaqItem {
  question: string;
  answer: string;
  citationIndex: number;
  sourceTitle: string;
  sourceSubject?: string;
}

export interface AudioDialogueTurn {
  speaker: 'Alex' | 'Sam';
  text: string;
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9α-ωμδεθρτλπ²³⁺⁻₀₁₂₃₄₅₆₇₈₉'_-]+/gi, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^['_-]+|['_-]+$/g, ''))
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
}

function stripLeadingTimestamp(line: string): string {
  return line
    .replace(/^(?:\[|\()?\s*\d{1,2}:\d{2}(?::\d{2})?\s*(?:\]|\))?[\s\-–—:|]*/g, '')
    .trim();
}

function isPlaceholderTitle(title: string): boolean {
  return /^(video|playlist)\s*[·•\-:]\s*[A-Za-z0-9_-]{6,}$/i.test(title.trim());
}

export function splitSentences(text: string): string[] {
  const lines = text
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .map((l) => stripLeadingTimestamp(l.replace(/^[-*•#>\d.)\s]+/, '').trim()))
    .filter(Boolean);

  const sentences: string[] = [];
  for (const line of lines) {
    const parts = line.split(/(?<=[.!?])\s+(?=[A-Z0-9\[(])/);
    for (const p of parts) {
      const cleaned = stripLeadingTimestamp(p.trim());
      if (cleaned.length >= 16) {
        sentences.push(cleaned);
      }
    }
  }
  return sentences;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function extractTopTerms(
  sources: NotebookSourceItem[],
  limit = 10
): { term: string; count: number }[] {
  const freq = new Map<string, number>();
  for (const src of sources) {
    const safeTitle = isPlaceholderTitle(src.title) ? '' : src.title;
    const cleanedContent = src.content.replace(/(?:\[|\()?\b\d{1,2}:\d{2}(?::\d{2})?\b(?:\]|\))?/g, ' ');
    for (const token of tokenize(`${safeTitle} ${cleanedContent}`)) {
      if (token.length < 3 || /^\d+$/.test(token) || /^\d{1,2}:\d{2}/.test(token)) continue;
      freq.set(token, (freq.get(token) ?? 0) + 1);
    }
  }
  return Array.from(freq.entries())
    .map(([term, count]) => ({ term, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

function getAllSentencesWithWeights(sources: NotebookSourceItem[]): ScoredSentence[] {
  const pool: {
    sourceIndex: number;
    sourceId: string;
    sourceTitle: string;
    sourceSubject?: string;
    text: string;
    tokens: string[];
  }[] = [];
  const docFreq = new Map<string, number>();

  sources.forEach((src, i) => {
    const sents = splitSentences(src.content);
    for (const s of sents) {
      const toks = tokenize(s);
      if (toks.length === 0) continue;
      pool.push({
        sourceIndex: i + 1,
        sourceId: src.id,
        sourceTitle: src.title,
        sourceSubject: src.subject,
        text: s,
        tokens: toks,
      });
      new Set(toks).forEach((t) => docFreq.set(t, (docFreq.get(t) ?? 0) + 1));
    }
  });

  const N = Math.max(1, pool.length);
  return pool.map((entry) => {
    let score = 0;
    const seen = new Set<string>();
    for (const t of entry.tokens) {
      if (seen.has(t)) continue;
      seen.add(t);
      const idf = Math.log(1 + N / (1 + (docFreq.get(t) ?? 1)));
      score += idf;
    }
    if (
      /\b(is|are|means|equals|law|rule|formula|always|never|because|must|principle|order)\b/i.test(
        entry.text
      )
    ) {
      score *= 1.18;
    }
    if (entry.text.includes(':')) {
      score *= 1.12;
    }
    const len = entry.text.length;
    if (len >= 45 && len <= 220) score *= 1.15;
    if (len > 320) score *= 0.78;

    return {
      sourceIndex: entry.sourceIndex,
      sourceId: entry.sourceId,
      sourceTitle: entry.sourceTitle,
      sourceSubject: entry.sourceSubject,
      text: entry.text,
      score,
    };
  });
}

export function generateSuggestedQuestions(sources: NotebookSourceItem[]): string[] {
  if (sources.length === 0) return [];
  const terms = extractTopTerms(sources, 6).map((t) => t.term);
  const suggestions: string[] = [];
  if (terms[0]) suggestions.push(`What are the key points about ${terms[0]}?`);
  if (terms[1] && terms[2]) suggestions.push(`How do ${terms[1]} and ${terms[2]} connect?`);
  if (terms[3]) suggestions.push(`Summarize the main rule or takeaway for ${terms[3]}.`);
  suggestions.push('Summarize my checked sources in bullet points.');
  return suggestions.slice(0, 4);
}

export function answerQuestionFromSources(
  question: string,
  activeSources: NotebookSourceItem[]
): GroundedAnswer {
  if (activeSources.length === 0) {
    return {
      text: 'No sources are currently checked. Select at least one source so I can ground the answer.',
      citations: [],
      matched: false,
    };
  }

  const qTokens = tokenize(question);
  const qPhrase = question.toLowerCase().replace(/[?!.,]+$/g, '').trim();
  const docFreq = new Map<string, number>();
  const sentences: {
    sourceIndex: number;
    sourceId: string;
    sourceTitle: string;
    text: string;
    tokens: string[];
    titleTokens: string[];
  }[] = [];

  activeSources.forEach((src, i) => {
    const titleTokens = tokenize(src.title);
    for (const s of splitSentences(src.content)) {
      const toks = tokenize(s);
      if (toks.length === 0) continue;
      sentences.push({
        sourceIndex: i + 1,
        sourceId: src.id,
        sourceTitle: src.title,
        text: s,
        tokens: toks,
        titleTokens,
      });
      new Set(toks).forEach((t) => docFreq.set(t, (docFreq.get(t) ?? 0) + 1));
    }
  });

  if (sentences.length === 0) {
    return {
      text: 'Your checked sources do not have enough text yet. Add notes, a video transcript, or a reading excerpt first.',
      citations: [],
      matched: false,
    };
  }

  const isSummaryQuery = /\b(summary|summarize|overview|brief|tl;?dr|main points|key takeaways|bullet)\b/i.test(
    question
  );
  if (isSummaryQuery && qTokens.length <= 5) {
    const ranked = getAllSentencesWithWeights(activeSources)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
    const citations: NotebookCitation[] = ranked.map((r) => ({
      index: r.sourceIndex,
      sourceId: r.sourceId,
      sourceTitle: r.sourceTitle,
      excerpt: r.text,
    }));
    const body = ranked.map((r) => `• ${r.text} [${r.sourceIndex}]`).join('\n');
    return {
      text: `Grounded overview from ${activeSources.length} checked source${activeSources.length === 1 ? '' : 's'}:\n\n${body}`,
      citations,
      matched: true,
    };
  }

  const N = Math.max(1, sentences.length);
  const scored = sentences
    .map((s) => {
      let score = 0;
      const sSet = new Set(s.tokens);
      const tSet = new Set(s.titleTokens);
      for (const qt of qTokens) {
        const idf = Math.log(1 + N / (1 + (docFreq.get(qt) ?? 1)));
        if (sSet.has(qt)) {
          score += idf * 2.2;
        } else {
          const stem = qt.length >= 4 ? qt.slice(0, qt.length - 1) : qt;
          if (stem.length >= 4 && s.tokens.some((tok) => tok.startsWith(stem))) {
            score += idf * 1.1;
          }
        }
        if (tSet.has(qt)) {
          score += 0.6;
        }
      }
      if (qPhrase.length >= 8 && s.text.toLowerCase().includes(qPhrase)) {
        score += 3.5;
      }
      return { ...s, score };
    })
    .filter((x) => x.score > 0.35)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  if (scored.length === 0) {
    return {
      text: 'No strong match found in the checked sources. Try keywords from your notes, check more sources, or paste extra material.',
      citations: [],
      matched: false,
    };
  }

  const chosen: typeof scored = [];
  for (const item of scored) {
    if (!chosen.some((c) => c.text.toLowerCase() === item.text.toLowerCase())) {
      chosen.push(item);
    }
  }

  const citations: NotebookCitation[] = chosen.map((c) => ({
    index: c.sourceIndex,
    sourceId: c.sourceId,
    sourceTitle: c.sourceTitle,
    excerpt: c.text,
  }));

  return {
    text: chosen.map((c) => `${c.text} [${c.sourceIndex}]`).join('\n\n'),
    citations,
    matched: true,
  };
}

export function buildStudyGuide(title: string, activeSources: NotebookSourceItem[]) {
  const totalWords = activeSources.reduce((sum, s) => sum + countWords(s.content), 0);
  const keyTerms = extractTopTerms(activeSources, 8);
  const ranked = getAllSentencesWithWeights(activeSources).sort((a, b) => b.score - a.score);

  const uniquePoints: ScoredSentence[] = [];
  for (const item of ranked) {
    if (uniquePoints.length >= 6) break;
    if (!uniquePoints.some((u) => u.text.toLowerCase() === item.text.toLowerCase())) {
      uniquePoints.push(item);
    }
  }

  const markdownLines = [
    `# ${title} — Study Guide`,
    '',
    `Sources used: ${activeSources.length} (${totalWords} words)`,
    '',
    '## Key Takeaways',
    ...uniquePoints.map((p) => `- ${p.text} [${p.sourceIndex}: ${p.sourceTitle}]`),
    '',
    '## Top Concepts',
    keyTerms.map((k) => `\`${k.term}\` (${k.count})`).join(', ') || 'None yet.',
  ];

  return {
    totalWords,
    keyTerms,
    takeaways: uniquePoints,
    markdown: markdownLines.join('\n'),
  };
}

export function buildGlossary(activeSources: NotebookSourceItem[]): {
  term: string;
  count: number;
  context: string;
  sourceTitle: string;
}[] {
  const terms = extractTopTerms(activeSources, 10);
  const allSents = getAllSentencesWithWeights(activeSources);
  return terms.map((item) => {
    const match = allSents.find((s) =>
      s.text.toLowerCase().includes(item.term.toLowerCase())
    );
    return {
      term: item.term,
      count: item.count,
      context: match ? match.text : 'Mentioned across your checked sources.',
      sourceTitle: match ? match.sourceTitle : activeSources[0]?.title || 'Source',
    };
  });
}

export function buildFaq(activeSources: NotebookSourceItem[]): GeneratedFaqItem[] {
  const allSents = getAllSentencesWithWeights(activeSources).sort((a, b) => b.score - a.score);
  const faqs: GeneratedFaqItem[] = [];

  for (const sent of allSents) {
    if (faqs.length >= 6) break;
    const colonIdx = sent.text.indexOf(':');
    let question = '';
    if (colonIdx > 3 && colonIdx < 52) {
      const head = sent.text.slice(0, colonIdx).trim();
      question = `What does "${head}" mean in your notes?`;
    } else {
      const matchIs = sent.text.match(/^([^.,;]{3,42}?)\s+(is|are|means|equals|occurs|depends)\b/i);
      if (matchIs) {
        question = `Explain ${matchIs[1].trim()}?`;
      } else {
        const keywords = tokenize(sent.text)
          .filter((t) => !/^\d+$/.test(t) && t.length >= 3)
          .slice(0, 3)
          .join(', ');
        if (!keywords) continue;
        question = `What key rule or point covers ${keywords}?`;
      }
    }
    if (faqs.some((f) => f.answer === sent.text)) continue;
    faqs.push({
      question,
      answer: sent.text,
      citationIndex: sent.sourceIndex,
      sourceTitle: sent.sourceTitle,
      sourceSubject: sent.sourceSubject,
    });
  }
  return faqs;
}

export function buildFlashcards(activeSources: NotebookSourceItem[]): GeneratedFlashcard[] {
  return buildFaq(activeSources).map((faq, idx) => ({
    id: `fc-${idx}-${faq.citationIndex}`,
    question: faq.question,
    answer: faq.answer,
    sourceTitle: faq.sourceTitle,
    sourceSubject: faq.sourceSubject,
  }));
}

export function buildAudioOverviewScript(
  notebookTitle: string,
  activeSources: NotebookSourceItem[]
): AudioDialogueTurn[] {
  if (activeSources.length === 0) return [];
  const guide = buildStudyGuide(notebookTitle, activeSources);
  const turns: AudioDialogueTurn[] = [
    {
      speaker: 'Alex',
      text: `Welcome back! Today we are doing a quick grounded audio recap on ${notebookTitle}, drawing from ${activeSources.length} source${activeSources.length === 1 ? '' : 's'} totaling ${guide.totalWords} words.`,
    },
  ];

  if (guide.keyTerms.length >= 2) {
    const top = guide.keyTerms.slice(0, 4).map((t) => t.term).join(', ');
    turns.push({
      speaker: 'Sam',
      text: `The biggest recurring themes across your notes are ${top}. Let's walk through the sharpest takeaways so they stick.`,
    });
  }

  guide.takeaways.slice(0, 5).forEach((point, i) => {
    turns.push({
      speaker: i % 2 === 0 ? 'Alex' : 'Sam',
      text: `From ${point.sourceTitle}: ${point.text}`,
    });
    if (i === 1) {
      turns.push({
        speaker: 'Alex',
        text: 'That is a classic point worth recalling actively before moving on to the next section.',
      });
    }
  });

  turns.push({
    speaker: 'Sam',
    text: `That wraps up your ${notebookTitle} recap. Next step: send the generated flashcards to your Grill Me drill to test yourself!`,
  });

  return turns;
}
