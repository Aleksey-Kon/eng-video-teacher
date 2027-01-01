import {normalize, wordsOf} from './learning.ts';
import type {Pair, QuizTerm, RecordWord} from './learning.ts';

type Index = {
  words: Record<string, string[]>;
  aliases: Record<string, string>;
  forms: Record<string, string>;
  weak: string[];
  priority: string[];
};

let words: Index['words'] = {};
let aliases: Index['aliases'] = {};
let forms: Index['forms'] = {};
let weak = new Set<string>();
let priority = new Set<string>();

export function loadWords(raw: string) {
  const data: Index = JSON.parse(raw);
  words = data.words;
  aliases = data.aliases;
  forms = data.forms;
  weak = new Set(data.weak);
  priority = new Set(data.priority);
}

function own<T>(table: Record<string, T>, key: string) {
  return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
}

function lemma(word: string) {
  return own(aliases, word) ?? word;
}

function headword(input: string) {
  const word = normalize(input.trim());
  return word.endsWith("'s") && !own(words, word) ? word.slice(0, -2) : word;
}

function translations(word: string) {
  const direct = own(words, word);
  const base = lemma(word);
  if (base === word) return direct ?? [];
  const root = own(words, base) ?? [];
  if (!direct || weak.has(word)) return root;
  return [...new Set([...direct, ...root])];
}

const russianWords = (text: string) =>
  text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\u0301/g, '')
    .match(/[а-я]+(?:-[а-я]+)*/g) ?? [];

function matchesForm(base: string, actual: string) {
  if (base === actual) return true;
  const pattern = forms[base];
  if (!pattern) return false;
  const split = pattern.indexOf('|');
  return (
    actual.startsWith(pattern.slice(0, split)) && pattern.includes('|' + actual.slice(split) + '|')
  );
}

// Only reorder real dictionary senses. A nearby subtitle alone is never a word translation.
function rank(values: string[], line: string) {
  const tokens = russianWords(line);
  let best = -1;
  let score = 0;
  if (tokens.length) {
    values.forEach((value, i) => {
      const phrase = russianWords(value);
      if (!phrase.length || (phrase.length === 1 && phrase[0]!.length < 2)) return;
      for (let j = 0; j + phrase.length <= tokens.length; j++) {
        if (!phrase.every((base, n) => matchesForm(base, tokens[j + n]!))) continue;
        const weight =
          phrase.length * 2 + Number(phrase.every((base, n) => base === tokens[j + n]));
        if (weight > score) {
          score = weight;
          best = i;
        }
      }
    });
  }
  if (best > 0) values = [values[best]!, ...values.slice(0, best), ...values.slice(best + 1)];
  return {values, matched: best >= 0};
}

export function offline(input: string, russian = ''): string[] {
  const values = translations(headword(input));
  return russian ? rank(values, russian).values : values;
}

export function expressionFor(word: string, english: string, russian = '') {
  const tokens = wordsOf(english);
  const i = tokens.indexOf(normalize(word));
  if (i < 0) return;
  for (let n = Math.min(4, tokens.length); n >= 2; n--) {
    for (let start = Math.max(0, i - n + 1); start <= i && start + n <= tokens.length; start++) {
      const phrase = tokens.slice(start, start + n);
      const text = phrase.join(' ');
      phrase[0] = lemma(phrase[0]!);
      const key = own(words, text) ? text : phrase.join(' ');
      const entry = own(words, key);
      if (!entry || weak.has(key)) continue;
      const {values, matched} = rank(entry, russian);
      if (matched || priority.has(key)) return {text, values};
    }
  }
}

const grammar = new Set(
  'a an the to of in on at for and or as if by is am are was were be been being has have had do does did i it we you he she they me my your his her its our their him them this that there so oh uh um ah'.split(
    ' ',
  ),
);

export function quizTerm(input: string, pair: Pair, item?: RecordWord): QuizTerm | null {
  const word = headword(input);
  const root = lemma(word);
  if (!item?.status && !item?.wrong && (grammar.has(word) || word.length < 2)) return null;
  let values = translations(word);
  const supplemental = !values.length;
  if (supplemental) values = item?.extra ?? [];
  if (!values.length) return null;
  const result = rank(values, pair.ru?.text ?? '');
  if (!result.matched) {
    if (supplemental || weak.has(root) || grammar.has(word) || word.includes("'")) return null;
    // Without a matching subtitle only use unambiguous entries or curated short glosses.
    if (values.length > 1 && ((!priority.has(word) && !priority.has(root)) || values.length > 2))
      return null;
    if (expressionFor(input, pair.en.text, pair.ru?.text)) return null;
  }
  return {values: result.values, lemma: root, matched: result.matched};
}
export async function online(word: string): Promise<string[]> {
  const response = await fetch(
    'https://api.mymemory.translated.net/get?langpair=en%7Cru&q=' + encodeURIComponent(word),
  );
  if (!response.ok) throw Error('Сервис недоступен');
  const data = await response.json();
  const results: string[] = [
    data.responseData?.translatedText,
    ...(data.matches ?? []).map((x: {translation: string}) => x.translation),
  ];
  if (Number(data.responseStatus) !== 200) throw Error('Сервис временно недоступен');
  return Array.from(
    new Set(results.filter((v) => typeof v === 'string' && /[а-яё]/i.test(v) && v.length < 100)),
  ).slice(0, 5);
}
