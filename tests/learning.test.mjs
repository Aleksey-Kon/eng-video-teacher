import test from 'node:test';
import assert from 'node:assert/strict';
import {
  align,
  clock,
  cueIndex,
  dialogueIndex,
  repeatTimeline,
  restorePause,
  quizRound,
  quizPlayback,
  answerQuestion,
  quizScore,
  withoutTrainingVideo,
  withoutWord,
  parseSrt,
  questions,
  repeatClip,
  sentences,
  wordsOf,
} from '../src/learning.ts';
const cue = (start, end, text) => ({start, end, text});
test('deleting a dictionary entry removes its status, counters and translations only for that form', () => {
  const vocab = {
    run: {status: 'hard', right: 3, wrong: 2, extra: ['бегать']},
    running: {status: 'new', right: 0, wrong: 1},
    tree: {right: 1, wrong: 0},
  };
  const saved = JSON.parse(JSON.stringify(withoutWord(vocab, 'run')));
  assert.deepEqual(saved, {running: vocab.running, tree: vocab.tree});
  assert.equal(vocab.run.wrong, 2);
  assert.deepEqual(withoutWord(saved, 'run'), saved);
  assert.deepEqual(withoutWord(withoutWord(saved, 'tree'), 'running'), {});
});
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
test('native timeline has every phase even when several short cues pass before JS responds', () => {
  const many = Array.from({length: 500}, (_, i) => cue(i * 150, i * 150 + 120, 'Hi!'));
  const timeline = repeatTimeline(align(many, []), ['en', 'ru', 'en']);
  assert.equal(timeline.length, 1500);
  assert.deepEqual(timeline[1498], {lang: 'ru', start: 74850, end: 74970});
  assert.equal(timeline[1499].lang, 'en');
  assert.equal(timeline[1500], undefined);
});
test('timeline keeps repeated phases and manual timing corrections', () => {
  const adjusted = align(en, ru, 4000);
  const clips = repeatTimeline(adjusted, ['en', 'en', 'ru']);
  assert.deepEqual(clips[0], clips[1]);
  assert.deepEqual(clips[2], {lang: 'ru', start: 5100, end: 6000});
  assert.deepEqual(clips[3], repeatClip(adjusted[1], 'en'));
  assert.deepEqual(repeatTimeline(adjusted, ['ru', 'en'])[0], clips[2]);
});
test('missing translation still preloads Russian sound at English times', () => {
  assert.deepEqual(repeatTimeline(align(en, []), ['en', 'ru'])[1], {
    lang: 'ru',
    start: 1000,
    end: 1900,
  });
});
test('switching or reopening selects the dialogue by time, independently of row height', () => {
  const grouped = sentences(en);
  assert.equal(dialogueIndex(en, 2500), 1);
  assert.equal(dialogueIndex(grouped, 2500), 0);
  assert.equal(dialogueIndex(grouped, 3100), 1);
  assert.equal(dialogueIndex(en, 0), 0);
  assert.equal(dialogueIndex(en, 7000), 3);
  assert.equal(dialogueIndex(grouped, grouped[1].start), 1);
});
test('remove only the old implicit half-second pause once', () => {
  assert.equal(restorePause({}), 0);
  assert.equal(restorePause({pause: 500}), 0);
  assert.equal(restorePause({pause: 500, pauseVersion: 1}), 500);
  assert.equal(restorePause({pause: 2000}), 2000);
});
const lookup = (w) => ['translation ' + w];
test('quiz warms the answered clip silently and starts it without a second seek', () => {
  assert.equal(quizPlayback(false, false, 0), null);
  const warm = quizPlayback(false, true, 0);
  assert.deepEqual(warm, {serial: 1, playing: false});
  const start = quizPlayback(false, true, 1);
  assert.deepEqual(start, {serial: warm.serial, playing: true});
  assert.deepEqual(quizPlayback(false, true, 2), {serial: 2, playing: true});
  assert.equal(quizPlayback(false, false, 0), null);
});
test('automatic clips play once, while restored feedback warms without autoplay', () => {
  const automatic = quizPlayback(true, false, 0);
  assert.deepEqual(automatic, {serial: 0, playing: true});
  assert.deepEqual(quizPlayback(true, true, 0), automatic);
  assert.deepEqual(quizPlayback(true, false, 1), {serial: 1, playing: true});
  for (const auto of [true, false]) {
    const restored = quizPlayback(auto, true, -1);
    assert.equal(restored.playing, false);
    assert.deepEqual(quizPlayback(auto, true, 1), {serial: restored.serial, playing: true});
  }
});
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
test('clip quiz uses the complete sentence and all its Russian lines without choosing a word', () => {
  const video = {
    id: 'one',
    en,
    offset: 0,
    position: 9999,
    ru: [cue(1000, 1900, 'Иди'), cue(2000, 3100, 'домой!'), ...ru.slice(1)],
  };
  const items = quizRound([video], {}, 'clip', 'all', () => {
    throw Error('must not need word lookup');
  });
  assert.equal(items.length, 3);
  const q = items.find((item) => item.correct === 'Иди домой!');
  assert.deepEqual(q.pair.en, cue(1000, 3100, 'Go home!'));
  assert.ok(items.every((item) => !('word' in item)));
  assert.ok(q.options.includes('Иди домой!'));
  assert.ok(!q.options.includes('Иди'));
});
test('clip quiz keeps phrases with identical vocabulary and filters any word in the passage', () => {
  const rows = [
    {en: cue(1, 2, 'Right now!'), ru: cue(1, 2, 'Прямо сейчас!')},
    {en: cue(3, 4, 'Now, right?'), ru: cue(3, 4, 'Уже пора?')},
  ];
  const result = questions(rows, {now: {status: 'hard'}}, 'clip', 'hard', 4, () => []);
  assert.equal(result.length, 2);
});
test('training runs all four stages from the library, with the original video for every replay', () => {
  const videos = [
    {id: 'one', en, ru, offset: 0, position: 0},
    {
      id: 'two',
      en: [cue(10, 100, 'Cold rain.')],
      ru: [cue(10, 100, 'Холодный дождь.')],
      offset: 0,
      position: 0,
    },
  ];
  const round = quizRound(videos, {}, 'training', 'all', lookup);
  assert.deepEqual(
    round.map((q) => q.type).filter((t, i) => !i || t !== round[i - 1].type),
    ['en', 'ru', 'listen', 'clip'],
  );
  assert.ok(round.some((q) => q.videoId === 'two'));
  for (const q of round) {
    const source = videos.find((v) => v.id === q.videoId);
    assert.ok(source.en.some((c) => c.start === q.pair.en.start));
  }
});

const video = (id) => ({
  id,
  name: 'Same title',
  uri: 'content://private/' + id,
  en,
  ru,
  offset: 0,
  position: 0,
});
function training(...ids) {
  const round = quizRound(ids.map(video), {}, 'training', 'all', lookup);
  return {round, index: 0, answers: []};
}

test('per-video and library training restore independently, including feedback and option order', () => {
  const one = training('one');
  const two = training('two');
  const all = training('one', 'two');
  const sessions = {
    one: answerQuestion(one, one.round[0].correct),
    two: {
      ...answerQuestion(
        two,
        two.round[0].options.find((a) => a !== two.round[0].correct),
      ),
      index: 1,
    },
    all,
  };
  const json = JSON.stringify(sessions);
  assert.ok(!json.includes('content://private'));
  const restored = JSON.parse(json);
  assert.deepEqual(restored, sessions);
  for (const id of ['one', 'two']) {
    assert.ok(restored[id].round.every((q) => q.videoId === id && !('video' in q)));
    assert.deepEqual(
      [...new Set(restored[id].round.map((q) => q.type))],
      ['en', 'ru', 'listen', 'clip'],
    );
  }
  assert.equal(quizScore(restored.one), 1);
  assert.equal(restored.one.answers[restored.one.index], one.round[0].correct);
  assert.equal(answerQuestion(restored.one, one.round[0].correct), restored.one);
  assert.equal(quizScore(restored.two), 0);
  assert.equal(restored.two.answers[restored.two.index], undefined);
  assert.deepEqual(restored.all.answers, []);
});
test('completed training keeps the final score and accepts no further answers', () => {
  let session = training('one');
  for (const q of session.round) {
    session = {...answerQuestion(session, q.correct), index: session.index + 1};
  }
  const restored = JSON.parse(JSON.stringify(session));
  assert.equal(restored.index, restored.round.length);
  assert.equal(quizScore(restored), restored.round.length);
  assert.equal(answerQuestion(restored, 'one more'), restored);
});
test('removing a video prunes only its questions and scores while preserving the active question', () => {
  const one = training('one'),
    two = training('two');
  const a = one.round[0],
    b = two.round[0],
    c = two.round[1];
  const all = {round: [a, b, c], answers: [a.correct, b.correct], index: 1};
  const sessions = {one, two, all};
  const next = withoutTrainingVideo(sessions, 'one');
  assert.equal(next.one, undefined);
  assert.equal(next.two, two);
  assert.deepEqual(next.all, {round: [b, c], answers: [b.correct], index: 0});
  assert.equal(quizScore(next.all), 1);
  assert.equal(quizScore(all), 2);
  assert.deepEqual(withoutTrainingVideo(next, 'two'), {});
  const removedActive = withoutTrainingVideo(
    {...sessions, all: {...all, index: 0, answers: [a.correct]}},
    'one',
  );
  assert.deepEqual(removedActive.all, {round: [b, c], answers: [], index: 0});
});
