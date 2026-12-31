import React, {useEffect, useMemo, useState} from 'react';
import {View, Text, ScrollView, Pressable, DeviceEventEmitter} from 'react-native';
import {Volume2, Play, ArrowRight, CheckCircle2} from 'lucide-react-native';
import {
  Video,
  Vocabulary,
  Question,
  RecordWord,
  QuizType,
  Filter,
  questions,
  align,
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
  video: Video;
  vocab: Vocabulary;
  openWord: OpenWord;
  back: () => void;
  update: (w: string, patch: Partial<RecordWord>) => void;
};
export function Quiz({video: v, vocab, openWord, back, update}: Props) {
  const [type, setType] = useState<QuizType>('en');
  const [filter, setFilter] = useState<Filter>('all');
  const [round, setRound] = useState<Question[]>([]);
  const [index, setIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [answer, setAnswer] = useState('');
  const [replay, setReplay] = useState(0);
  const pairs = useMemo(() => align(v.en, v.ru, v.offset), [v]);
  const q = round[index];
  const lookup = (word: string) => {
    const values = offline(word);
    return values.length ? values : vocab[word]?.extra ?? [];
  };
  function start() {
    const qs = questions(pairs, vocab, type, filter, v.position, lookup);
    if (!qs.length) {
      warn('Недостаточно слов для этого фильтра. Выберите другой набор.');
      return;
    }
    setRound(qs);
    setIndex(0);
    setScore(0);
    setAnswer('');
    setReplay(0);
  }
  useEffect(() => {
    if (q && type === 'listen') speak(q.word);
  }, [q, type]);
  function choose(option: string) {
    if (answer || !q) return;
    const good = option === q.correct;
    setAnswer(option);
    if (good) setScore(score + 1);
    const field = good ? 'right' : 'wrong';
    update(q.word, {[field]: (vocab[q.word]?.[field] ?? 0) + 1});
  }
  const showVideo = q && (type === 'clip' || replay > 0);
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('studyPlayback', (event) => {
      if (event.id === v.id && event.kind === 'error') warn('Ошибка плеера · ' + event.message);
    });
    return () => sub.remove();
  }, [v.id]);
  return (
    <View style={s.screen}>
      <Header title="Квиз" back={back} />
      <ScrollView key={index} contentContainerStyle={s.page}>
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
            <Text style={s.eyebrow}>Слова из видео</Text>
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
            <Button title="Другой режим" secondary onPress={() => setRound([])} />
          </>
        ) : (
          <>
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
            {type === 'listen' ? (
              <Button icon={Volume2} title="Прослушать слово" onPress={() => speak(q.word)} />
            ) : type === 'clip' ? (
              <Button
                icon={Play}
                secondary
                title="Повторить фрагмент"
                onPress={() => setReplay(replay + 1)}
              />
            ) : (
              <Text style={s.title}>{type === 'en' ? q.word : lookup(q.word)[0]}</Text>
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
                  {answer === q.correct ? 'Верно!' : 'Правильный ответ — ' + q.correct}
                </Text>
                <Pressable onPress={() => openWord(q.word, v, v.en.indexOf(q.pair.en))}>
                  <Text style={s.text}>
                    {q.word} — {lookup(q.word).join(', ')}
                  </Text>
                </Pressable>
                <StatusRow
                  status={vocab[q.word]?.status}
                  onChange={(status) => update(q.word, {status})}
                />
                <Caption
                  text={q.pair.en.text}
                  vocab={vocab}
                  onWord={(w) => openWord(w, v, v.en.indexOf(q.pair.en))}
                />
                <Text style={s.sub}>{q.pair.ru?.text}</Text>
                {type !== 'clip' && (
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
                    setIndex(index + 1);
                    setReplay(0);
                    setAnswer('');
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
