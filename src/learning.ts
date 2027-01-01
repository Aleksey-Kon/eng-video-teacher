export type Cue = {start: number; end: number; text: string};
export type Pair = {en: Cue; ru: Cue | null};

export function repeatClip(pair: Pair, lang: string) {
  const {start, end} = lang === 'ru' && pair.ru ? pair.ru : pair.en;
  return {lang, start, end};
}

// Android owns the cursor while playing. One row can have multiple visits to the same language.
export function repeatTimeline(pairs: Pair[], order: string[]) {
  return pairs.flatMap((pair) => order.map((lang) => repeatClip(pair, lang)));
}

export function dialogueIndex(cues: Cue[], time: number) {
  const i = cueIndex(cues, time);
  if (i < 0) return 0;
  return time >= cues[i]!.end && i + 1 < cues.length ? i + 1 : i;
}

export function restorePause(saved: {pause?: number; pauseVersion?: number}) {
  // 500 was the implicit default before the gapless player. Keep explicit choices after migration.
  return saved.pauseVersion === 1 || saved.pause !== 500 ? saved.pause ?? 0 : 0;
}
export type Status = 'known' | 'hard' | 'new';
export type RecordWord = {status?: Status; right: number; wrong: number; extra?: string[]};
export type Vocabulary = Record<string, RecordWord>;

export function withoutWord(vocab: Vocabulary, word: string): Vocabulary {
  const next = {...vocab};
  delete next[word];
  return next;
}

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
export const quizOrder: QuizType[] = ['en', 'ru', 'listen', 'clip'];
export type QuizTerm = {values: string[]; lemma: string; matched: boolean};
type QuizLookup = (word: string, pair: Pair) => QuizTerm | string[] | null;
export type Question = {pair: Pair; options: string[]; correct: string} & (
  | {type: 'clip'}
  | {type: Exclude<QuizType, 'clip'>; word: string; meaning?: string}
);
export type QuizSession = {
  round: (Question & {videoId: string})[];
  index: number;
  // The current question can already have an answer while feedback is on screen.
  answers: string[];
};
export type TrainingSessions = Record<string, QuizSession>;

// Prepare a hidden, paused player after answering. Reuse its seek serial on the first tap.
export function quizPlayback(automatic: boolean, answered: boolean, replay: number) {
  if (replay > 0 || (automatic && replay === 0)) return {serial: replay, playing: true};
  return answered ? {serial: 1, playing: false} : null;
}

export function answerQuestion(session: QuizSession, option: string): QuizSession {
  const {round, index, answers} = session;
  if (index !== answers.length || !round[index]?.options.includes(option)) return session;
  return {...session, answers: [...answers, option]};
}

export function quizScore({round, answers}: QuizSession) {
  return answers.filter((answer, i) => answer === round[i]?.correct).length;
}

export function withoutTrainingVideo(sessions: TrainingSessions, videoId: string) {
  const next = {...sessions};
  delete next[videoId];
  const all = sessions.all;
  if (!all) return next;
  const keep = (_: unknown, i: number) => all.round[i]!.videoId !== videoId;
  const round = all.round.filter(keep);
  if (round.length) {
    next.all = {
      round,
      index: all.round.slice(0, all.index).filter(keep).length,
      answers: all.answers.filter(keep),
    };
  } else delete next.all;
  return next;
}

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
export type AnkiNote = {
  word: string;
  translation: string;
  status?: Status;
  example: string;
  exampleRu: string;
};

export function ankiNotes(words: string[], vocab: Vocabulary, lookup: (word: string) => string[]) {
  const notes: AnkiNote[] = [];
  for (const word of new Set(words)) {
    const item = vocab[word];
    const values = [...lookup(word), ...(item?.extra ?? [])].map((s) => s.trim()).filter(Boolean);
    if (!values.length) continue;
    notes.push({
      word,
      translation: [...new Set(values)].join(', '),
      status: item?.status,
      example: '',
      exampleRu: '',
    });
  }
  return notes;
}

// Scan each transcript at most once, even when exporting the entire dictionary.
export function withAnkiExamples(notes: AnkiNote[], videos: Video[]) {
  const result = notes.map((n) => ({...n}));
  const pending = new Map(result.map((n) => [n.word, n]));
  for (const video of videos) {
    if (!pending.size) break;
    const matches: {cue: Cue; notes: AnkiNote[]}[] = [];
    for (const cue of video.en) {
      const found: AnkiNote[] = [];
      for (const word of wordsOf(cue.text)) {
        const note = pending.get(word);
        if (note) {
          found.push(note);
          pending.delete(word);
        }
      }
      if (found.length) matches.push({cue, notes: found});
      if (!pending.size) break;
    }
    const pairs = align(
      matches.map((m) => m.cue),
      video.ru,
      video.offset,
    );
    matches.forEach((match, i) => {
      for (const note of match.notes) {
        note.example = match.cue.text;
        note.exampleRu = pairs[i]?.ru?.text ?? '';
      }
    });
  }
  return result;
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
function eligible(word: string, vocab: Vocabulary, filter: Filter) {
  if (filter === 'wrong') return !!vocab[word]?.wrong;
  if (filter === 'hard' || filter === 'new') return vocab[word]?.status === filter;
  return true;
}

function answerKey(text: string) {
  return text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\u0301/g, '')
    .replace(/[^а-яa-z0-9]+/g, ' ')
    .trim();
}

// Each answer belongs to the entire playback interval. Dictionary coverage and the first
// occurrence of individual words have no bearing on the available fragment translations.
function clipQuestions(
  pairs: Pair[],
  vocab: Vocabulary,
  filter: Filter,
  position: number,
): Question[] {
  const pool = shuffle(pairs.filter((p) => p.ru?.text.trim() && wordsOf(p.en.text).length));
  const answers = new Map<string, string>();
  const translations = new Map<string, Set<string>>();
  for (const pair of pool) {
    const text = pair.ru!.text,
      en = answerKey(pair.en.text),
      ru = answerKey(text);
    if (!ru) continue;
    answers.set(ru, text);
    if (!translations.has(en)) translations.set(en, new Set());
    translations.get(en)!.add(ru);
  }
  if (answers.size < 2) return [];
  const choices = [...answers];
  const quiz: Question[] = [];
  const seen = new Set<string>();
  for (const pair of pool) {
    const correct = pair.ru!.text;
    const key = answerKey(correct);
    if (!key || seen.has(key) || (filter === 'seen' && pair.en.end > position)) continue;
    if (!wordsOf(pair.en.text).some((w) => eligible(w, vocab, filter))) continue;
    const synonyms = translations.get(answerKey(pair.en.text))!;
    const options: string[] = [];
    const start = Math.floor(Math.random() * choices.length);
    for (let n = 0; n < choices.length; n++) {
      const [other, text] = choices[(start + n) % choices.length]!;
      if (!synonyms.has(other)) options.push(text);
      if (options.length === 3) break;
    }
    if (!options.length) continue;
    quiz.push({type: 'clip', pair, correct, options: shuffle([...options, correct])});
    seen.add(key);
    if (quiz.length === 10) break;
  }
  return quiz;
}

type Candidate = QuizTerm & {word: string; pair: Pair};

function wordPool(pairs: Pair[], lookup: QuizLookup, seenUntil: number) {
  const pool = new Map<string, Candidate>();
  for (const pair of pairs) {
    for (const word of wordsOf(pair.en.text)) {
      const previous = pool.get(word);
      // An unseen occurrence may supply an option, but must never replace a watched example.
      if (
        previous &&
        previous.pair.en.end <= seenUntil &&
        (previous.matched || pair.en.end > seenUntil)
      )
        continue;
      const entry = lookup(word, pair);
      if (!entry) continue;
      const term = Array.isArray(entry) ? {values: entry, lemma: word, matched: false} : entry;
      if (!term.values[0]) continue;
      if (
        !previous ||
        term.matched ||
        (pair.en.end <= seenUntil && previous.pair.en.end > seenUntil)
      )
        pool.set(word, {word, pair, ...term});
    }
  }
  return [...pool.values()];
}

function wordQuestions(
  pool: Candidate[],
  vocab: Vocabulary,
  type: Exclude<QuizType, 'clip'>,
  filter: Filter,
  position: number,
): Question[] {
  const candidates = shuffle([...pool]);
  const targets = candidates
    .filter((term) => term.matched)
    .concat(candidates.filter((term) => !term.matched));
  const label = (term: Candidate) => (type === 'ru' ? term.word : term.values[0]!);
  const quiz: Question[] = [],
    seen = new Set<string>(),
    meanings = new Set<string>();
  for (const term of targets) {
    const {word, pair, lemma, values} = term;
    if (filter === 'seen' && pair.en.end > position) continue;
    if (!eligible(word, vocab, filter)) continue;
    const meaning = values[0]!,
      key = answerKey(meaning);
    if (!key || seen.has(lemma) || meanings.has(key)) continue;
    const correct = label(term);
    const options = [correct];
    const senses = new Set(values.map(answerKey));
    const families = new Set([lemma]);
    const start = Math.floor(Math.random() * candidates.length);
    for (let n = 0; n < candidates.length && options.length < 4; n++) {
      const other = candidates[(start + n) % candidates.length]!;
      if (families.has(other.lemma) || other.values.some((t) => senses.has(answerKey(t)))) continue;
      options.push(label(other));
      other.values.forEach((t) => senses.add(answerKey(t)));
      families.add(other.lemma);
    }
    if (options.length > 1) {
      seen.add(lemma);
      meanings.add(key);
      quiz.push({type, pair, word, meaning, correct, options: shuffle(options)});
      if (quiz.length === 10) break;
    }
  }
  return quiz;
}

export function questions(
  pairs: Pair[],
  vocab: Vocabulary,
  type: QuizType,
  filter: Filter,
  position: number,
  lookup: QuizLookup,
): Question[] {
  if (type === 'clip') return clipQuestions(pairs, vocab, filter, position);
  const pool = wordPool(pairs, lookup, filter === 'seen' ? position : Infinity);
  return wordQuestions(pool, vocab, type, filter, position);
}

// Playback can fall back to a nearby cue. Quizzes shouldn't grade a neighbouring line.
function quizPairs(cues: Cue[], video: Video) {
  const pairs = align(cues, video.ru, video.offset);
  for (const pair of pairs) {
    if (
      pair.ru &&
      (pair.ru.end <= pair.en.start + video.offset || pair.ru.start >= pair.en.end + video.offset)
    )
      pair.ru = null;
  }
  return pairs;
}

export function quizRound(
  videos: Video[],
  vocab: Vocabulary,
  mode: QuizType | 'training',
  filter: Filter,
  lookup: QuizLookup,
) {
  const owners = new Map<Pair, string>();
  const lines: Pair[] = [],
    fragments: Pair[] = [];
  for (const video of videos) {
    if (mode !== 'clip') {
      for (const pair of quizPairs(video.en, video)) {
        lines.push(pair);
        owners.set(pair, video.id);
      }
    }
    if (mode === 'clip' || mode === 'training') {
      for (const pair of quizPairs(sentences(video.en), video)) {
        if (!pair.ru) continue;
        fragments.push(pair);
        owners.set(pair, video.id);
      }
    }
  }
  if (mode === 'training') {
    shuffle(lines);
    filter = 'all';
  }
  const position = videos[0]?.position ?? 0;
  const pool = wordPool(lines, lookup, filter === 'seen' ? position : Infinity);
  const types = mode === 'training' ? quizOrder : [mode];
  return types.flatMap((type) => {
    const items =
      type === 'clip'
        ? clipQuestions(fragments, vocab, filter, position)
        : wordQuestions(pool, vocab, type, filter, position);
    return items.map((q) => ({...q, videoId: owners.get(q.pair)!}));
  });
}
export function clock(ms: number) {
  const n = Math.floor(Math.max(0, ms) / 1000);
  return [Math.floor(n / 60), n % 60].map((x) => String(x).padStart(2, '0')).join(':');
}
