import test from 'node:test';
import assert from 'node:assert/strict';
import {
  align,
  clock,
  cueIndex,
  nextRepeat,
  parseSrt,
  questions,
  repeatClip,
  sentences,
  wordsOf,
} from '../src/learning.ts';
const cue = (start, end, text) => ({start, end, text});
const en = [
  cue(1000, 1900, 'Go'),
  cue(2000, 3100, 'home!'),
  cue(3200, 4500, 'Coming?'),
  cue(5000, 6000, 'Here.'),
];
const ru = [cue(1200, 3000, 'Иди домой!'), cue(3300, 4600, 'Идёшь?'), cue(5100, 6000, 'Здесь.')];
test('SRT timestamps, markup and CRLF', () => {
  assert.deepEqual(
    parseSrt('1\r\n00:01:01,040 --> 00:01:02,005\r\n<i>Go</i>\r\nhome!\r\n\r\n2\r\nbad'),
    [cue(61040, 62005, 'Go home!')],
  );
  assert.equal(clock(61040), '01:01');
});
test('group by sentence, preserve input and separate long gaps', () => {
  assert.deepEqual(sentences(en), [cue(1000, 3100, 'Go home!'), ...en.slice(2)]);
  assert.equal(sentences([en[0], en[3]]).length, 2);
  assert.equal(en[0].end, 1900);
});
test('matches different track boundaries and applies manual correction', () => {
  assert.equal(align(sentences(en), ru)[0].ru.text, 'Иди домой!');
  assert.equal(align([en[0]], ru, 4000)[0].ru.text, 'Здесь.');
  assert.equal(align([en[0]], ru, 9999)[0].ru, null);
  assert.equal(align([{...ru[0], text: 'Two lines'}], en)[0].ru.text, 'Go home!');
  assert.equal(cueIndex(en, 999), -1);
  assert.equal(cueIndex(en, 3200), 2);
});
test('contractions, case, forms and SDH notes', () => {
  assert.deepEqual(wordsOf('[laughter] Go, goes, going, went! I’m here.'), [
    'go',
    'goes',
    'going',
    'went',
    "i'm",
    'here',
  ]);
});
const pairs = align(en, ru);
test('preloads Russian timing, then the next English row', () => {
  const order = ['en', 'ru'];
  assert.deepEqual(nextRepeat(pairs, order, 0, 0), {
    row: 0,
    phase: 1,
    clip: {lang: 'ru', start: 1200, end: 3000},
  });
  assert.deepEqual(nextRepeat(pairs, order, 0, 1), {
    row: 1,
    phase: 0,
    clip: {lang: 'en', start: 2000, end: 3100},
  });
  assert.equal(nextRepeat(pairs, order, pairs.length - 1, 1), null);
});
test('preload follows repeated languages and manual timing corrections', () => {
  const adjusted = align(en, ru, 4000);
  const order = ['en', 'en', 'ru'];
  assert.deepEqual(nextRepeat(adjusted, order, 0, 0).clip, repeatClip(adjusted[0], 'en'));
  assert.deepEqual(nextRepeat(adjusted, order, 0, 1).clip, {lang: 'ru', start: 5100, end: 6000});
  assert.deepEqual(nextRepeat(adjusted, ['ru', 'en'], 0, 1).clip, repeatClip(adjusted[1], 'ru'));
});
test('missing translation still preloads Russian sound at English times', () => {
  const clips = align(en, []);
  assert.deepEqual(nextRepeat(clips, ['en', 'ru', 'en'], 0, 0).clip, {
    lang: 'ru',
    start: 1000,
    end: 1900,
  });
  assert.deepEqual(nextRepeat(clips, ['en', 'ru', 'en'], 0, 1).clip, repeatClip(clips[0], 'en'));
});
const lookup = (w) => ['translation ' + w];
for (const type of ['en', 'ru', 'listen', 'clip']) {
  test('quiz ' + type + ' uses unique options including the right answer', () => {
    const quiz = questions(pairs, {}, type, 'all', 0, lookup);
    assert.ok(quiz.length >= 3);
    for (const q of quiz) {
      assert.equal(new Set(q.options).size, q.options.length);
      assert.ok(q.options.includes(q.correct));
      assert.equal(
        q.correct,
        type === 'clip' ? q.pair.ru.text : type === 'ru' ? q.word : lookup(q.word)[0],
      );
    }
  });
}
test('filters only target words, keeps distractors available', () => {
  const vocab = {go: {status: 'hard', wrong: 1, right: 0}};
  for (const filter of ['hard', 'wrong', 'seen']) {
    const quiz = questions(pairs, vocab, 'ru', filter, 1900, lookup);
    assert.deepEqual(
      quiz.map((q) => q.correct),
      ['go'],
    );
    assert.equal(quiz[0].options.length, 4);
  }
  assert.equal(questions(pairs, vocab, 'en', 'new', 0, lookup).length, 0);
});

test('SDH sounds are not repeated or matched to an adjacent translation', () => {
  const sound = cue(3000, 3300, '[music playing]');
  assert.equal(align([sound], ru)[0].ru, null);
  const line = cue(3300, 4200, '[Bob] Hello!');
  assert.deepEqual(sentences([sound, line]), [line]);
});
