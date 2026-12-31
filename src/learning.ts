export type Cue = {start: number; end: number; text: string};
export type Pair = {en: Cue; ru: Cue | null};

export function repeatClip(pair: Pair, lang: string) {
  const {start, end} = lang === 'ru' && pair.ru ? pair.ru : pair.en;
  return {lang, start, end};
}

// Use the very same plan for preloading and for the transition at the clip boundary.
export function nextRepeat(pairs: Pair[], order: string[], index: number, step: number) {
  const phase = (step + 1) % order.length;
  const row = phase === 0 ? index + 1 : index;
  const pair = pairs[row];
  if (!pair) return null;
  return {row, phase, clip: repeatClip(pair, order[phase]!)};
}
export type Status = 'known' | 'hard' | 'new';
export type RecordWord = {status?: Status; right: number; wrong: number; extra?: string[]};
export type Vocabulary = Record<string, RecordWord>;
export type Video = {
  id: string;
  name: string;
  uri: string;
  cover?: string;
  duration: number;
  position: number;
  en: Cue[];
  ru: Cue[];
  offset: number;
};
export type QuizType = 'en' | 'ru' | 'listen' | 'clip';
export type Filter = 'all' | 'new' | 'hard' | 'wrong' | 'seen';
export type Question = {word: string; pair: Pair; options: string[]; correct: string};

function timestamp(value: string) {
  const parts = value.replace(',', '.').split(':');
  return Math.round(1000 * parts.reduce((t, x) => t * 60 + Number(x), 0));
}

// All input formats are converted to SRT by the Android importer.
export function parseSrt(text: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of text
    .replace(/\r/g, '')
    .trim()
    .split(/\n[ \t]*\n/)) {
    const lines = block.split('\n');
    const i = lines.findIndex((line) => line.includes('-->'));
    if (i < 0) continue;
    const times = lines[i]!.match(/(?:\d+:)?\d\d:\d\d[.,]\d+/g);
    if (!times || times.length < 2) continue;
    const start = timestamp(times[0]!),
      end = timestamp(times[1]!);
    const clean = lines
      .slice(i + 1)
      .join(' ')
      .replace(/<[^>]*>|\{\\[^}]*\}/g, '')
      .replace(/\\N/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
    if (clean && end > start) cues.push({start, end, text: clean});
  }
  return cues.sort((a, b) => a.start - b.start);
}
// SDH captions often describe sounds that have no equivalent in a dialogue track.
function hasSpeech(text: string) {
  return /[a-z]/i.test(text.replace(/\[[^\]]*\]/g, ''));
}
export function sentences(cues: Cue[]): Cue[] {
  const out: Cue[] = [];
  for (const cue of cues) {
    if (!hasSpeech(cue.text)) continue;
    const prev = out[out.length - 1];
    if (
      prev &&
      !/[.!?…]["'”’)\]]*$/.test(prev.text) &&
      cue.start - prev.end < 1300 &&
      cue.end - prev.start <= 12500
    ) {
      prev.end = Math.max(prev.end, cue.end);
      prev.text += ' ' + cue.text;
    } else out.push({...cue});
  }
  return out.length ? out : cues;
}
export function align(en: Cue[], ru: Cue[], offset = 0): Pair[] {
  // Positive correction moves Russian captions and the Russian playback window later.
  let first = 0;
  return en.map((phrase) => {
    if (!hasSpeech(phrase.text)) return {en: phrase, ru: null};
    const target = phrase.start + offset,
      until = phrase.end + offset;
    while (first < ru.length && ru[first]!.end < target - 1000) first++;
    let best = 0,
      matches: Cue[] = [],
      nearest: Cue | undefined;
    for (let j = first; j < ru.length && ru[j]!.start <= until + 1000; j++) {
      const cue = ru[j]!;
      const overlap = Math.min(until, cue.end) - Math.max(target, cue.start);
      if (overlap > Math.min(phrase.end - phrase.start, cue.end - cue.start) * 0.25)
        matches.push(cue);
      if (!nearest || overlap > best) {
        nearest = cue;
        best = overlap;
      }
    }
    if (!matches.length && nearest) matches = [nearest];
    const translation = matches.length
      ? {
          start: matches[0]!.start,
          end: Math.max(...matches.map((c) => c.end)),
          text: matches.map((c) => c.text).join(' '),
        }
      : null;
    return {en: phrase, ru: translation};
  });
}
export function cueIndex(cues: Cue[], time: number) {
  let lo = 0,
    hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid]!.start <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
export const tokens = (text: string) => text.split(/([a-z]+(?:['’\-][a-z]+)*)/gi);
export const normalize = (word: string) => word.toLowerCase().replace(/’/g, "'");
export function wordsOf(text: string) {
  return tokens(text.replace(/\[[^\]]*\]/g, ''))
    .filter((_, i) => i % 2)
    .map(normalize);
}
function shuffle<T>(values: T[]) {
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1)),
      temp = values[i]!;
    values[i] = values[j]!;
    values[j] = temp;
  }
  return values;
}
export function questions(
  pairs: Pair[],
  vocab: Vocabulary,
  type: QuizType,
  filter: Filter,
  position: number,
  lookup: (w: string) => string[],
): Question[] {
  const pool = new Map<string, Pair>();
  for (const pair of pairs) {
    if (type === 'clip' && !pair.ru) continue;
    for (const w of wordsOf(pair.en.text)) {
      if (!pool.has(w) && lookup(w).length) pool.set(w, pair);
    }
  }
  const candidates = shuffle([...pool.keys()]);
  const label = (w: string) =>
    type === 'clip' ? pool.get(w)!.ru!.text : type === 'ru' ? w : lookup(w)[0]!;
  const quiz: Question[] = [],
    seen = new Set<string>();
  for (const word of candidates) {
    const pair = pool.get(word)!,
      stats = vocab[word];
    if (filter === 'seen' && pair.en.end > position) continue;
    if (filter === 'wrong' && !stats?.wrong) continue;
    if ((filter === 'hard' || filter === 'new') && stats?.status !== filter) continue;
    const correct = label(word);
    if (seen.has(correct)) continue;
    const options = [correct];
    const start = Math.floor(Math.random() * candidates.length);
    for (let n = 0; n < candidates.length && options.length < 4; n++) {
      const other = candidates[(start + n) % candidates.length]!;
      if (type !== 'clip' && lookup(other).some((t) => lookup(word).includes(t))) continue;
      const option = label(other);
      if (!options.includes(option)) options.push(option);
    }
    if (options.length > 1) {
      seen.add(correct);
      quiz.push({pair, word, correct, options: shuffle(options)});
      if (quiz.length === 10) break;
    }
  }
  return quiz;
}
export function clock(ms: number) {
  const n = Math.floor(Math.max(0, ms) / 1000);
  return [Math.floor(n / 60), n % 60].map((x) => String(x).padStart(2, '0')).join(':');
}
