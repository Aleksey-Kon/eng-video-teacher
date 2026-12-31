import React, {useEffect, useMemo, useState} from 'react';
import {View, Text, ScrollView, Pressable, DeviceEventEmitter} from 'react-native';
import {Volume2, Play, ArrowRight, CheckCircle2} from 'lucide-react-native';
import {
  Video,
  Vocabulary,
  QuizSession,
  answerQuestion,
  quizScore,
  RecordWord,
  QuizType,
  Filter,
  quizRound,
  quizOrder,
  wordsOf,
} from './learning';
import {
  s,
  color,
  Header,
  Button,
  Pill,
  OpenWord,
  Player,
  Caption,
  StatusRow,
  speak,
  warn,
} from './ui';
import {offline} from './dictionary';
const modes = {
  en: 'Английский → русский',
  ru: 'Русский → английский',
  listen: 'На слух',
  clip: 'Перевод фрагмента',
};
const filters = {
  all: 'Все',
  new: 'Неизвестные',
  hard: 'Сложные',
  wrong: 'С ошибками',
  seen: 'Просмотренные',
};
type Props = {
  videos: Video[];
  training?: {
    title: string;
    session: QuizSession;
    save: (session: QuizSession) => void;
  };
  vocab: Vocabulary;
  openWord: OpenWord;
  back: () => void;
  update: (w: string, patch: Partial<RecordWord>) => void;
};
function lookup(word: string, vocab: Vocabulary) {
  const values = offline(word);
  return values.length ? values : vocab[word]?.extra ?? [];
}

export function createQuizSession(
  videos: Video[],
  vocab: Vocabulary,
  mode: QuizType | 'training',
  filter: Filter = 'all',
): QuizSession {
  const round = quizRound(videos, vocab, mode, filter, (w) => lookup(w, vocab));
  return {round, index: 0, answers: []};
}

const emptyQuiz: QuizSession = {round: [], index: 0, answers: []};
export function Quiz({videos, training, vocab, openWord, back, update}: Props) {
  const [type, setType] = useState<QuizType>('en');
  const [filter, setFilter] = useState<Filter>('all');
  const [manual, setManual] = useState(emptyQuiz);
  const session = training?.session ?? manual;
  const save = training?.save ?? setManual;
  const {round, index, answers} = session;
  const score = quizScore(session);
  const answer = answers[index];
  // Restoring feedback should not automatically replay an answered clip.
  const [replay, setReplay] = useState(() => (answer ? -1 : 0));
  const q = round[index];
  const v = videos.find((video) => video.id === q?.videoId) ?? videos[0]!;
  const mode = q?.type ?? type;
  function start() {
    const next = createQuizSession(videos, vocab, training ? 'training' : type, filter);
    if (!next.round.length) {
      warn('Недостаточно слов для этого фильтра. Выберите другой набор.');
      return;
    }
    save(next);
    setReplay(0);
  }
  useEffect(() => {
    if (!answer && q?.type === 'listen') speak(q.word);
  }, [q, answer]);
  function choose(option: string) {
    const next = answerQuestion(session, option);
    if (!q || next === session) return;
    save(next);
    const good = option === q.correct;
    if (q.type === 'clip') return;
    const field = good ? 'right' : 'wrong';
    update(q.word, {[field]: (vocab[q.word]?.[field] ?? 0) + 1});
  }
  const showVideo = q && ((mode === 'clip' && replay >= 0) || replay > 0);
  const stages = useMemo(
    () => quizOrder.filter((t) => round.some((item) => item.type === t)),
    [round],
  );
  function inspect(word: string) {
    const line = v.en.findIndex(
      (c) =>
        c.start >= q.pair.en.start && c.start < q.pair.en.end && wordsOf(c.text).includes(word),
    );
    openWord(word, v, line < 0 ? undefined : line);
  }
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('studyPlayback', (event) => {
      if (event.id === v.id && event.kind === 'error') warn('Ошибка плеера · ' + event.message);
    });
    return () => sub.remove();
  }, [v.id]);
  return (
    <View style={s.screen}>
      <Header title={training ? 'Тренировка' : 'Квиз'} back={back} />
      <ScrollView key={index} contentContainerStyle={s.page}>
        {training && (
          <Text style={s.sub} numberOfLines={2}>
            {training.title}
          </Text>
        )}
        {!round.length ? (
          <>
            <Text style={s.h}>{v.name}</Text>
            <Text style={s.eyebrow}>Тип вопросов</Text>
            {(Object.keys(modes) as QuizType[]).map((t) => (
              <Pressable
                key={t}
                onPress={() => setType(t)}
                style={[
                  s.card,
                  s.row,
                  {borderWidth: 1, borderColor: t === type ? color.accent : 'transparent'},
                ]}
              >
                <Text style={[s.text, {flex: 1}]}>{modes[t]}</Text>
                {t === type && <CheckCircle2 color={color.accent} />}
              </Pressable>
            ))}
            <Text style={s.eyebrow}>{type === 'clip' ? 'Фрагменты видео' : 'Слова из видео'}</Text>
            <View style={s.wrap}>
              {(Object.keys(filters) as Filter[]).map((f) => (
                <Pill
                  key={f}
                  label={filters[f]}
                  onPress={() => setFilter(f)}
                  active={filter === f}
                />
              ))}
            </View>
            <Button title="Начать квиз" onPress={start} icon={Play} />
          </>
        ) : !q ? (
          <>
            <Text style={s.title}>
              Верно {score} из {round.length}
            </Text>
            <Button title="Ещё раз" onPress={start} />
            {!training && (
              <Button title="Другой режим" secondary onPress={() => setManual(emptyQuiz)} />
            )}
          </>
        ) : (
          <>
            <Text style={s.h}>
              {training ? stages.indexOf(mode) + 1 + '/' + stages.length + ' · ' : ''}
              {modes[mode]}
            </Text>
            <Text style={s.eyebrow}>
              Вопрос {index + 1} / {round.length} · Верно {score}
            </Text>
            {showVideo && (
              <Player
                style={{width: '100%', aspectRatio: 16 / 9, backgroundColor: 'black'}}
                command={JSON.stringify({
                  id: v.id,
                  uri: v.uri,
                  serial: replay,
                  start: q.pair.en.start,
                  end: q.pair.en.end,
                  lang: 'en',
                  playing: true,
                })}
              />
            )}
            {q.type === 'listen' ? (
              <Button icon={Volume2} title="Прослушать слово" onPress={() => speak(q.word)} />
            ) : q.type === 'clip' ? (
              <Button
                icon={Play}
                secondary
                title="Повторить фрагмент"
                onPress={() => setReplay(replay + 1)}
              />
            ) : (
              <Text style={s.title}>{q.type === 'en' ? q.word : lookup(q.word, vocab)[0]}</Text>
            )}
            {q.options.map((option, i) => (
              <Pressable
                key={option}
                disabled={!!answer}
                style={[
                  s.card,
                  s.row,
                  {
                    borderWidth: 1,
                    borderColor: !answer
                      ? 'transparent'
                      : option === q.correct
                      ? color.known
                      : option === answer
                      ? color.new
                      : 'transparent',
                  },
                ]}
                onPress={() => choose(option)}
              >
                <Text style={s.eyebrow}>{'ABCD'[i]}</Text>
                <Text style={[s.text, {flex: 1}]}>{option}</Text>
              </Pressable>
            ))}
            {!!answer && (
              <>
                <Text style={[s.h, {color: answer === q.correct ? color.known : color.new}]}>
                  {answer === q.correct
                    ? 'Верно!'
                    : q.type === 'clip'
                    ? 'Правильный перевод'
                    : 'Правильный ответ — ' + q.correct}
                </Text>
                {q.type !== 'clip' && (
                  <>
                    <Pressable onPress={() => inspect(q.word)}>
                      <Text style={s.text}>
                        {q.word} — {lookup(q.word, vocab).join(', ')}
                      </Text>
                    </Pressable>
                    <StatusRow
                      status={vocab[q.word]?.status}
                      onChange={(status) => update(q.word, {status})}
                    />
                  </>
                )}
                <Caption text={q.pair.en.text} vocab={vocab} onWord={inspect} />
                <Text style={mode === 'clip' ? s.text : s.sub}>{q.pair.ru?.text}</Text>
                {mode !== 'clip' && (
                  <Button
                    title="Смотреть фрагмент"
                    secondary
                    icon={Play}
                    onPress={() => setReplay(replay + 1)}
                  />
                )}
                <Button
                  title={index + 1 === round.length ? 'Итоги' : 'Далее'}
                  icon={ArrowRight}
                  onPress={() => {
                    save({...session, index: index + 1});
                    setReplay(0);
                  }}
                />
              </>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}
