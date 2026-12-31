import test from 'node:test';
import assert from 'node:assert/strict';
import {ankiNotes, withAnkiExamples} from '../src/learning.ts';

const vocab = {
  now: {status: 'hard', extra: ['теперь', 'сейчас']},
  lost: {status: 'new'},
  sun: {status: 'known', extra: ['солнце']},
  other: {extra: ['другой']},
};
const lookup = (word) => (word === 'now' ? ['сейчас ', ''] : []);

test('Anki export respects the visible words, keeps statuses and merges unique meanings', () => {
  const notes = ankiNotes(['now', 'lost', 'now', 'sun'], vocab, lookup);
  assert.deepEqual(notes, [
    {word: 'now', translation: 'сейчас, теперь', status: 'hard', example: '', exampleRu: ''},
    {word: 'sun', translation: 'солнце', status: 'known', example: '', exampleRu: ''},
  ]);
  assert.deepEqual(ankiNotes(['lost'], vocab, lookup), []);
  assert.deepEqual(ankiNotes([], vocab, lookup), []);
});

test('Anki examples match full words, align with the configured offset and leave source data intact', () => {
  const notes = ankiNotes(['now', 'sun', "i'm", 'other'], vocab, () => ['перевод']);
  const videos = [
    {
      uri: 'content://private',
      name: 'Private video',
      offset: 3000,
      en: [
        {start: 10, end: 100, text: '[sun] Nowhere.'},
        {start: 500, end: 1000, text: 'Sun, sun, NOW!'},
      ],
      ru: [
        {start: 500, end: 1000, text: 'Иная фраза.'},
        {start: 3500, end: 4000, text: 'Солнце, сейчас!'},
      ],
    },
    {en: [{start: 10, end: 300, text: 'I’m here now.'}], ru: [], offset: 0},
  ];
  const examples = withAnkiExamples(notes, videos);
  assert.deepEqual(
    examples.map((n) => n.example),
    ['Sun, sun, NOW!', 'Sun, sun, NOW!', 'I’m here now.', ''],
  );
  assert.equal(examples[1].exampleRu, 'Солнце, сейчас!');
  assert.equal(examples[2].exampleRu, '');
  assert.ok(notes.every((n) => !n.example && !n.exampleRu));
  assert.doesNotMatch(JSON.stringify(examples), /content:|Private video/);
});
