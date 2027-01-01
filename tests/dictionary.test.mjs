import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadWords, offline, quizTerm, expressionFor} from '../src/dictionary.ts';
import {questions, quizRound} from '../src/learning.ts';

const asset = new URL('../android/app/src/main/assets/words.json', import.meta.url);
loadWords(readFileSync(asset, 'utf8'));

function pair(english, russian, start = 0) {
  const cue = (text) => ({start, end: start + 900, text});
  return {en: cue(english), ru: russian ? cue(russian) : null};
}

test('the bundled dictionary handles English inflections and ranks senses by Russian word forms', () => {
  for (const [word, line, expected] of [
    ['bank', 'На берегу реки.', 'берег'],
    ['bank', 'В банке.', 'банк'],
    ['watch', 'Я потерял свои часы.', 'часы'],
    ['watched', 'Смотрели кино.', 'смотреть'],
    ['running', 'Мы бегали.', 'бегать'],
    ['caught', 'Мы его поймали!', 'поймать'],
    ['studied', 'Вы изучали это?', 'изучать'],
    ['wrote', 'Он написал письмо.', 'написать'],
    ['light', 'Рюкзак был лёгким.', 'лёгкий'],
    ['dog', 'ПЕС!', 'пёс'],
    ['play', 'Мы видели пьесу.', 'пьеса'],
    ['bats', 'Летучие мыши!', 'летучая мышь'],
  ]) {
    const term = quizTerm(word, pair(word, line));
    assert.ok(term?.matched, word);
    assert.equal(term.values[0], expected, word);
    assert.equal(offline(word, line)[0], expected, word);
  }
  assert.equal(offline('WATCH')[0], 'смотреть');
  assert.equal(offline('children')[0], 'дети');
  assert.equal(offline('teacher’s')[0], 'учитель');
  assert.equal(offline('forest').includes('носовой'), false);
  assert.deepEqual(offline('notindictionaryxyz'), []);
});

test('inflected expressions are shown as a unit and do not generate misleading literal prompts', () => {
  const row = pair('He gave up.', 'Он сдался.');
  for (const word of ['gave', 'up']) {
    const hint = expressionFor(word, row.en.text, row.ru.text);
    assert.equal(hint.text, 'gave up');
    assert.equal(hint.values[0], 'сдаться');
    assert.equal(quizTerm(word, row), null);
  }
  assert.equal(
    expressionFor('looking', 'Looking for someone?', 'Ищете кого-то?').values[0],
    'искать',
  );
  assert.equal(quizTerm('the', pair('The dog', 'Собака')), null);
  assert.equal(quizTerm('watch', pair('Watch!', 'Осторожно!')), null);
  assert.equal(quizTerm('watch', pair('Watch!', 'Часовой.')), null);
});

test('local training persists the selected sense in both directions and keeps complete clip answers', (t) => {
  const network = t.mock.method(globalThis, 'fetch', () => {
    throw Error('unexpected network request');
  });
  const pairs = [
    pair('The bank.', 'На берегу реки.'),
    pair('Watch!', 'Часы!', 1000),
    pair('Hello!', 'Привет!', 2000),
    pair('Rain.', 'Дождь.', 3000),
  ];
  const video = {
    id: 'sample',
    position: 5000,
    offset: 0,
    en: pairs.map((p) => p.en),
    ru: pairs.map((p) => p.ru),
  };
  const round = JSON.parse(JSON.stringify(quizRound([video], {}, 'training', 'all', quizTerm)));
  for (const mode of ['en', 'ru', 'listen']) {
    const q = round.find((item) => item.type === mode && item.word === 'bank');
    assert.equal(q.meaning, 'берег');
    assert.equal(q.correct, mode === 'ru' ? 'bank' : 'берег');
    assert.ok(q.options.includes(q.correct));
    assert.ok(!q.options.includes('банк'));
  }
  assert.ok(round.some((q) => q.type === 'clip' && q.correct === 'На берегу реки.'));
  assert.equal(network.mock.callCount(), 0);
});

test('no other valid translation or spelling from the same word family is offered as wrong', () => {
  const rows = [
    pair('watch', 'Часы.'),
    pair('watched', 'Смотрели.'),
    pair('look', 'Взгляд.'),
    pair('dog', 'Собака.'),
    pair('puppy', 'Щенок.'),
    pair('book', 'Книга.'),
    pair('cold', 'Холодно.'),
  ];
  const vocab = {watch: {status: 'hard'}, dog: {status: 'hard'}};
  const lookup = (w, p) => (w === 'puppy' ? ['щенок', 'ПЕС!'] : quizTerm(w, p));
  for (const type of ['ru', 'en', 'listen']) {
    const qs = questions(rows, vocab, type, 'hard', 0, lookup);
    assert.equal(qs.length, 2);
    const watch = qs.find((q) => q.word === 'watch');
    assert.ok(!watch.options.some((s) => ['look', 'watched', 'взгляд', 'смотреть'].includes(s)));
    const dog = qs.find((q) => q.word === 'dog');
    assert.ok(!dog.options.some((s) => ['puppy', 'щенок'].includes(s)));
  }
});

test('prefer a confirmed occurrence but respect watched boundaries', () => {
  const rows = [pair('bank', 'Там.'), pair('dog', 'Пёс.'), pair('bank', 'У берега.', 1000)];
  const get = (filter) =>
    questions(rows, {}, 'en', filter, 900, quizTerm).find((q) => q.word === 'bank');
  assert.equal(get('all').pair.en.start, 1000);
  assert.equal(get('seen').pair.en.start, 0);
});

test('fragment options exclude other translations of identical speech and neighbouring subtitles', () => {
  const rows = [pair('Yes!', 'Да!'), pair('Yes.', 'Ага.', 1000), pair('Hello.', 'Привет.', 2000)];
  const video = {
    id: 'one',
    position: 0,
    offset: 0,
    en: [...rows.map((p) => p.en), pair('Another.', null, 3000).en],
    ru: rows.map((p) => p.ru),
  };
  const clips = quizRound([video], {}, 'clip', 'all', quizTerm);
  assert.equal(clips.length, 3);
  for (const q of clips) {
    if (q.pair.en.text.startsWith('Yes')) assert.equal(q.options.length, 2);
    assert.notEqual(q.pair.en.text, 'Another.');
  }
});
