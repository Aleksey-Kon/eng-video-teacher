import React, {useEffect, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  View,
} from 'react-native';
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context';
import {
  BookOpen,
  BrainCircuit,
  Clapperboard,
  Film,
  Play,
  Plus,
  Settings2,
  Trash2,
  Volume2,
  X,
  Search,
  ChevronRight,
  Globe2,
  FileUp,
} from 'lucide-react-native';
import {
  Video,
  Vocabulary,
  Status,
  RecordWord,
  QuizSession,
  TrainingSessions,
  quizScore,
  withoutTrainingVideo,
  withoutWord,
  clock,
  wordsOf,
  align,
  restorePause,
} from './learning';
import {expressionFor, offline, online, loadWords} from './dictionary';
import {
  s,
  color,
  appName,
  AppSwitch,
  Button,
  IconButton,
  Illustration,
  labels,
  statuses,
  Pill,
  StatusRow,
  native,
  warn,
  speak,
  OpenWord,
} from './ui';
import {Import} from './Import';
import {Watch} from './Watch';
import {Quiz, createQuizSession} from './Quiz';
import {AnkiExport} from './AnkiExport';

const projectUrl = 'https://github.com/Aleksey-Kon/eng-video-teacher';
const projectLabel = 'изучение с помощью видео';
function openProject() {
  Linking.openURL(projectUrl).catch(() => Alert.alert('Не удалось открыть GitHub', projectUrl));
}

const tabs = [
  ['Видеотека', Clapperboard],
  ['Словарь', BookOpen],
  ['Тренировка', BrainCircuit],
  ['Настройки', Settings2],
] as const;
const initial = {
  videos: [] as Video[],
  vocab: {} as Vocabulary,
  training: {} as TrainingSessions,
  showRu: true,
  size: 20,
  order: 'EN → RU',
  pause: 0,
  pauseVersion: 1,
};
export type Data = typeof initial;
type Mode = 'import' | 'watch' | 'repeat' | 'quiz' | 'training';
type Selection = {word: string; video?: Video; index?: number};
function trainingProgress(session: QuizSession) {
  const {index, round} = session;
  const score = quizScore(session);
  return index === round.length
    ? 'Итоги · Верно ' + score + ' из ' + round.length
    : 'Вопрос ' + (index + 1) + ' из ' + round.length + ' · Верно ' + score;
}

function TrainingCard({
  video,
  session,
  start,
}: {
  video: Video;
  session?: QuizSession;
  start: () => void;
}) {
  const tint = session && session.index === session.round.length ? color.known : color.accent;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={start}
      style={({pressed}) => [s.card, s.row, {padding: 12, opacity: pressed ? 0.75 : 1}]}
    >
      <View
        style={[
          s.center,
          {
            width: 86,
            aspectRatio: 1.5,
            borderRadius: 10,
            overflow: 'hidden',
            backgroundColor: color.raised,
          },
        ]}
      >
        {video.cover ? (
          <Image source={{uri: video.cover}} style={{width: '100%', height: '100%'}} />
        ) : (
          <Film size={26} color={color.dim} />
        )}
      </View>
      <View style={{flex: 1, gap: 5}}>
        <Text style={[s.text, {fontWeight: '700'}]} numberOfLines={2}>
          {video.name}
        </Text>
        <Text style={[s.sub, {color: tint}]}>
          {session ? trainingProgress(session) : 'Начать тренировку'}
        </Text>
        {session && (
          <View style={{height: 4, backgroundColor: color.line, borderRadius: 2}}>
            <View
              style={{
                height: 4,
                borderRadius: 2,
                width: `${(100 * session.answers.length) / session.round.length}%`,
                backgroundColor: tint,
              }}
            />
          </View>
        )}
      </View>
      <ChevronRight color={color.dim} size={20} />
    </Pressable>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.screen}>
        <StatusBar barStyle="light-content" />
        <Library />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
function Library() {
  const [data, setData] = useState(initial);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [tab, setTab] = useState(0);
  const [route, navigate] = useState<{mode: Mode; id?: string; start?: number}>();
  const [busy, setBusy] = useState(false);

  const [word, setWord] = useState<Selection>();
  const [query, search] = useState('');
  const [filter, setFilter] = useState<Status>();
  const [exporting, setExporting] = useState(false);
  const {videos, vocab, training} = data;
  const selected = videos.find((v) => v.id === route?.id);
  const trainingKey = route?.id ?? 'all';
  const openWord: OpenWord = (w, video, index) => setWord({word: w, video, index});
  const back = () => {
    if (!busy) navigate(undefined);
  };
  useEffect(() => {
    Promise.all([native.read(), native.dictionary()])
      .then(([raw, words]) => {
        loadWords(words);
        if (raw) {
          const saved = JSON.parse(raw);
          setData({...initial, ...saved, pause: restorePause(saved), pauseVersion: 1});
        }
        setLoaded(true);
      })
      .catch(() => setError(true));
  }, []);
  useEffect(() => {
    if (loaded) native.write(JSON.stringify(data)).catch(warn);
  }, [data, loaded]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (route) {
        back();
        return true;
      }
      if (tab) {
        setTab(0);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  });
  function updateVideo(id: string, patch: Partial<Video>) {
    setData((old) => ({
      ...old,
      videos: old.videos.map((v) => (v.id === id ? {...v, ...patch} : v)),
    }));
  }
  function updateWord(key: string, patch: Partial<RecordWord>) {
    setData((old) => {
      const item = {...{right: 0, wrong: 0}, ...old.vocab[key], ...patch};
      const next = {...old.vocab, [key]: item};
      if (!item.status && !item.right && !item.wrong && !item.extra) delete next[key];
      return {...old, vocab: next};
    });
  }
  function saveTraining(key: string, session: QuizSession) {
    setData((old) => ({...old, training: {...old.training, [key]: session}}));
  }
  function removeWord(key: string) {
    Alert.alert(
      'Удалить «' + key + '» из словаря?',
      'Отметка, статистика слова и сохранённые онлайн-переводы удалятся. Встроенный перевод останется доступен.',
      [
        {text: 'Отмена', style: 'cancel'},
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: () => setData((old) => ({...old, vocab: withoutWord(old.vocab, key)})),
        },
      ],
    );
  }
  function startTraining(video?: Video) {
    const key = video?.id ?? 'all';
    if (!training[key]) {
      const session = createQuizSession(video ? [video] : videos, vocab, 'training');
      if (!session.round.length) {
        warn('Недостаточно разных переводов для тренировки. Выберите другое видео.');
        return;
      }
      saveTraining(key, session);
    }
    navigate({mode: 'training', id: video?.id});
  }
  function remove(v: Video) {
    Alert.alert('Убрать из видеотеки?', 'Исходный файл и изученные слова сохранятся.', [
      {text: 'Отмена'},
      {
        text: 'Убрать',
        onPress: () => {
          const next = {
            ...data,
            videos: videos.filter((item) => item.id !== v.id),
            training: withoutTrainingVideo(training, v.id),
          };
          native
            .write(JSON.stringify(next))
            .then(() => {
              setData(next);
              return native.remove(v.id);
            })
            .catch(warn);
        },
      },
    ]);
  }
  if (!loaded)
    return (
      <View style={[s.screen, s.center]}>
        {error ? (
          <Text style={s.text}>Не удалось прочитать видеотеку</Text>
        ) : (
          <ActivityIndicator color={color.accent} />
        )}
      </View>
    );
  const add = () => navigate({mode: 'import'});
  function tile(v: Video) {
    const progress = Math.min(1, v.position / v.duration);
    return (
      <View style={[s.card, {padding: 0, overflow: 'hidden'}]}>
        <Pressable
          onPress={() => navigate({mode: 'watch', id: v.id})}
          style={[s.center, {aspectRatio: 2.05, backgroundColor: color.raised}]}
        >
          {v.cover ? (
            <Image
              source={{uri: v.cover}}
              style={{width: '100%', height: '100%', position: 'absolute'}}
            />
          ) : (
            <Film size={44} color={color.dim} />
          )}
          <View
            style={[
              s.center,
              {backgroundColor: '#100F20AB', width: 58, height: 58, borderRadius: 32},
            ]}
          >
            <Play color="white" fill="white" size={25} />
          </View>
          <Text
            style={{
              position: 'absolute',
              right: 12,
              bottom: 13,
              color: 'white',
              backgroundColor: '#110F20D9',
              padding: 5,
              borderRadius: 7,
            }}
          >
            {clock(v.position)} / {clock(v.duration)}
          </Text>
          <View
            style={{
              position: 'absolute',
              bottom: 0,
              height: 4,
              width: '100%',
              backgroundColor: color.line,
            }}
          >
            <View
              style={{
                height: 4,
                width: (progress * 100 + '%') as `${number}%`,
                backgroundColor: color.accent,
              }}
            />
          </View>
        </Pressable>
        <View style={{paddingHorizontal: 15, paddingBottom: 16, gap: 12}}>
          <View style={s.row}>
            <Text style={[s.h, {flex: 1}]} numberOfLines={3}>
              {v.name}
            </Text>
            <IconButton icon={Trash2} label="Убрать видео" onPress={() => remove(v)} />
          </View>
          <View style={s.wrap}>
            <Pill label="Субтитры" active onPress={() => navigate({mode: 'watch', id: v.id})} />
            <Pill label="EN / RU" onPress={() => navigate({mode: 'repeat', id: v.id})} />
            <Pill label="Квиз" onPress={() => navigate({mode: 'quiz', id: v.id})} />
          </View>
        </View>
      </View>
    );
  }
  const list = Object.keys(vocab)
    .filter((k) => (!filter || vocab[k]?.status === filter) && k.includes(query.toLowerCase()))
    .sort();
  const count = (key: Status) => Object.keys(vocab).filter((k) => vocab[k]?.status === key).length;
  const home = (
    <View style={s.screen}>
      <View style={{paddingHorizontal: 20, paddingTop: 18, paddingBottom: 10}}>
        <Text style={{color: color.accent, fontSize: 14, fontWeight: '700', letterSpacing: 0.4}}>
          {projectLabel}
        </Text>
        <View style={[s.row, {minHeight: 52, justifyContent: 'space-between', flexWrap: 'wrap'}]}>
          <Text style={s.title}>{tabs[tab]![0]}</Text>
          {tab === 0 && (
            <View style={s.row}>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={projectLabel + ' на GitHub'}
                onPress={openProject}
                style={({pressed}) => [
                  s.center,
                  {width: 44, height: 44, opacity: pressed ? 0.65 : 1},
                ]}
              >
                <Image
                  source={require('./assets/github-invertocat-white.png')}
                  style={{width: 32, height: 32}}
                  resizeMode="contain"
                  accessible={false}
                />
              </Pressable>
              <IconButton icon={Plus} label="Добавить видео" primary onPress={add} />
            </View>
          )}
          {tab === 1 && (
            <Button
              title="В Anki"
              icon={FileUp}
              disabled={!list.length}
              onPress={() => setExporting(true)}
            />
          )}
        </View>
      </View>
      {tab === 2 && videos.length > 0 && (
        <View style={{paddingHorizontal: 20, paddingBottom: 10, gap: 8}}>
          <Button title="Все видео" icon={BrainCircuit} onPress={() => startTraining()} />
          {training.all && (
            <Text style={[s.sub, {textAlign: 'center'}]}>{trainingProgress(training.all)}</Text>
          )}
        </View>
      )}
      {tab === 0 || tab === 2 ? (
        <FlatList
          key={tab}
          data={videos}
          keyExtractor={(v) => v.id}
          renderItem={({item}) =>
            tab === 2 ? (
              <TrainingCard
                video={item}
                session={training[item.id]}
                start={() => startTraining(item)}
              />
            ) : (
              tile(item)
            )
          }
          contentContainerStyle={[s.page, {flexGrow: 1, paddingTop: 6}]}
          ListEmptyComponent={
            <View style={[s.center, {flex: 1, gap: 14}]}>
              <Illustration />
              <Text style={[s.h, {fontSize: 24, textAlign: 'center'}]}>
                {tab === 0 ? 'Добавьте первое видео' : 'Тренировка по видео'}
              </Text>
              <Text
                style={[
                  s.sub,
                  {
                    textAlign: 'center',
                    maxWidth: 295,
                    fontSize: 16,
                    lineHeight: 24,
                    marginBottom: 10,
                  },
                ]}
              >
                {tab === 0
                  ? 'Смотрите с субтитрами, слушайте фразы на двух языках и учите слова.'
                  : 'Добавьте видео, чтобы тренироваться на словах и фразах из него.'}
              </Text>
              <Button title="Выбрать видео" icon={Plus} onPress={add} />
              <Text style={s.sub}>MKV · MP4</Text>
            </View>
          }
        />
      ) : tab === 1 ? (
        <FlatList
          data={list}
          keyExtractor={(k) => k}
          contentContainerStyle={[s.page, {paddingTop: 4, gap: 10}]}
          ListHeaderComponent={
            <View style={{gap: 14, marginBottom: 8}}>
              <View style={[s.card, s.row, {paddingVertical: 6}]}>
                <Search color={color.dim} size={20} />
                <TextInput
                  placeholder="Найти слово"
                  placeholderTextColor={color.dim}
                  style={[s.text, {flex: 1}]}
                  value={query}
                  onChangeText={search}
                />
              </View>
              <View style={s.wrap}>
                {statuses.map((k) => (
                  <Pill
                    key={k}
                    label={labels[k] + '  ' + count(k)}
                    active={filter === k}
                    tint={color[k]}
                    onPress={() => setFilter(filter === k ? undefined : k)}
                  />
                ))}
              </View>
            </View>
          }
          ListEmptyComponent={
            <Text style={s.sub}>
              Здесь появятся слова, которые вы отметите в субтитрах или квизе.
            </Text>
          }
          renderItem={({item: k}) => (
            <View style={[s.card, s.row, {paddingVertical: 12}]}>
              <Pressable accessibilityRole="button" onPress={() => openWord(k)} style={{flex: 1}}>
                <Text style={[s.h, {color: color[vocab[k]?.status ?? 'white']}]}>{k}</Text>
                <Text style={s.sub} numberOfLines={1}>
                  {[...offline(k), ...(vocab[k]?.extra ?? [])].join(', ')}
                </Text>
              </Pressable>
              <IconButton
                icon={Trash2}
                label={'Удалить «' + k + '» из словаря'}
                onPress={() => removeWord(k)}
              />
            </View>
          )}
        />
      ) : (
        <ScrollView contentContainerStyle={s.page}>
          <View style={s.card}>
            <Text style={s.h}>Субтитры</Text>
            <View style={s.row}>
              <Text style={[s.text, {flex: 1}]}>Показывать перевод</Text>
              <AppSwitch
                accessibilityLabel="Показывать перевод"
                value={data.showRu}
                onValueChange={(showRu) => setData({...data, showRu})}
              />
            </View>
            <View style={s.wrap}>
              {[16, 20, 24, 28].map((size) => (
                <Pill
                  key={size}
                  label={size + ' пт'}
                  active={data.size === size}
                  onPress={() => setData({...data, size})}
                />
              ))}
            </View>
          </View>
          <View style={s.card}>
            <Text style={s.h}>Порядок воспроизведения</Text>
            <View style={s.wrap}>
              {['EN → RU', 'EN → RU → EN', 'RU → EN', 'EN → EN → RU'].map((order) => (
                <Pill
                  key={order}
                  label={order}
                  active={order === data.order}
                  onPress={() => setData({...data, order})}
                />
              ))}
            </View>
            <Text style={s.sub}>Пауза между фразами</Text>
            <View style={s.wrap}>
              {[0, 500, 1000, 2000].map((pause) => (
                <Pill
                  key={pause}
                  label={pause === 0 ? 'Без паузы' : pause / 1000 + ' с'}
                  active={pause === data.pause}
                  onPress={() => setData({...data, pause})}
                />
              ))}
            </View>
          </View>
          <View style={s.card}>
            <Text style={s.h}>Данные и словарь</Text>
            <Text style={s.sub}>
              Словарь, квизы и тренировки работают без интернета. Прогресс хранится на телефоне.
              Онлайн-перевод по запросу отправляет в MyMemory только выбранное слово.
            </Text>
            <Text style={s.sub}>
              FreeDict + WikDict · English–Русский 2025.11.23 · Karl Bartel, Wiktionary / DBnary.
              Исходные данные под CC BY-SA 3.0.
            </Text>
            <Text style={s.sub}>
              Переводы и словоформы · OpenRussian.org. Объединённый словарь с дополнениями
              распространяется под CC BY-SA 4.0.
            </Text>
          </View>
          <View style={s.card}>
            <Text style={s.h}>{appName}</Text>
            <Text style={s.sub}>Разработчик · Aleksey Kon Games</Text>
          </View>
        </ScrollView>
      )}
      <View
        style={[
          s.row,
          {gap: 0, borderTopColor: color.raised, borderTopWidth: 1, paddingVertical: 10},
        ]}
      >
        {tabs.map(([label, Icon], i) => (
          <Pressable key={label} onPress={() => setTab(i)} style={[s.center, {flex: 1, gap: 5}]}>
            <View
              style={{
                backgroundColor: i === tab ? '#302550' : 'transparent',
                borderRadius: 13,
                paddingHorizontal: 15,
                paddingVertical: 5,
              }}
            >
              <Icon size={22} color={i === tab ? color.accent : color.dim} />
            </View>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{color: i === tab ? color.accent : color.dim, fontSize: 12, fontWeight: '600'}}
            >
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
  return (
    <>
      {!route ? (
        home
      ) : route.mode === 'import' ? (
        <Import
          back={back}
          busy={busy}
          setBusy={setBusy}
          complete={(v) => {
            setData((old) => ({...old, videos: [v, ...old.videos]}));
            setTab(0);
            navigate(undefined);
          }}
        />
      ) : route.mode === 'training' ? (
        <Quiz
          key={trainingKey}
          videos={selected ? [selected] : videos}
          training={{
            title: selected?.name ?? 'Все видео',
            session: training[trainingKey]!,
            save: (session) => saveTraining(trainingKey, session),
          }}
          vocab={vocab}
          update={updateWord}
          back={back}
          openWord={openWord}
        />
      ) : (
        selected &&
        (route.mode === 'quiz' ? (
          <Quiz
            videos={[selected]}
            vocab={vocab}
            update={updateWord}
            back={back}
            openWord={openWord}
          />
        ) : (
          <Watch
            key={selected.id + String(route.start)}
            video={selected}
            repeat={route.mode === 'repeat'}
            data={data}
            back={back}
            openWord={openWord}
            start={route.start}
            save={(patch) => updateVideo(selected.id, patch)}
            setPause={(pause) => setData((old) => ({...old, pause}))}
            setRepeat={(enabled) => navigate({...route, mode: enabled ? 'repeat' : 'watch'})}
          />
        ))
      )}
      {exporting && (
        <AnkiExport words={list} vocab={vocab} videos={videos} close={() => setExporting(false)} />
      )}
      {word && (
        <WordModal
          selection={word}
          data={data}
          close={() => setWord(undefined)}
          play={(id, start) => {
            setWord(undefined);
            navigate({mode: route?.mode === 'repeat' ? 'repeat' : 'watch', id, start});
          }}
          update={updateWord}
        />
      )}
    </>
  );
}

function WordModal({
  selection,
  data,
  close,
  update,
  play,
}: {
  selection: Selection;
  data: Data;
  close: () => void;
  update: (k: string, patch: Partial<RecordWord>) => void;
  play: (id: string, start: number) => void;
}) {
  const {word, video, index} = selection;
  const item = data.vocab[word];
  const [loading, setLoading] = useState(false);
  const active = React.useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const examples = React.useMemo(
    () =>
      data.videos
        .flatMap((v) => {
          const n =
            v.id === video?.id && index != null
              ? index
              : v.en.findIndex((c) => wordsOf(c.text).includes(word));
          const cue = v.en[n];
          if (!cue) return [];
          return [{v, cue, ru: align([cue], v.ru, v.offset)[0]?.ru?.text}];
        })
        .sort((a, b) => Number(b.v.id === video?.id) - Number(a.v.id === video?.id)),
    [data.videos, video, index, word],
  );
  const example = examples[0];
  const expression = example && expressionFor(word, example.cue.text, example.ru);
  const meanings = [...new Set([...offline(word, example?.ru), ...(item?.extra ?? [])])];
  async function translate() {
    setLoading(true);
    try {
      const extra = await online(word);
      if (!active.current) return;
      if (extra.length) update(word, {extra});
      else warn('Перевод не найден');
    } catch {
      if (active.current) warn('Не удалось получить перевод. Проверьте подключение к интернету.');
    } finally {
      if (active.current) setLoading(false);
    }
  }
  return (
    <Modal transparent visible onRequestClose={close} animationType="slide">
      <SafeAreaView style={s.shade}>
        <Pressable style={{flex: 1}} onPress={close} />
        <View style={s.sheet}>
          <ScrollView contentContainerStyle={s.page}>
            <View style={s.row}>
              <Text style={[s.title, {flex: 1}]}>{word}</Text>
              <IconButton label="Произнести" icon={Volume2} onPress={() => speak(word)} />
              <IconButton icon={X} label="Закрыть" onPress={close} />
            </View>
            {expression && (
              <Text selectable style={[s.text, {color: color.accent}]}>
                {expression.text} — {expression.values.slice(0, 3).join(', ')}
              </Text>
            )}
            <Text selectable style={s.h}>
              {meanings.join(' · ') || 'Нет в офлайн-словаре'}
            </Text>
            {!item?.extra && (
              <Button
                secondary
                icon={Globe2}
                title={loading ? 'Поиск…' : 'Перевести онлайн · MyMemory'}
                disabled={loading}
                onPress={translate}
              />
            )}
            <StatusRow status={item?.status} onChange={(status) => update(word, {status})} />
            {!!item && (
              <Text style={s.sub}>
                Верно {item.right} · Ошибок {item.wrong}
              </Text>
            )}
            {examples.map(({v, cue, ru}) => (
              <Pressable
                key={v.id}
                style={[s.card, {backgroundColor: color.raised}]}
                onPress={() => play(v.id, cue.start)}
              >
                <Text style={s.text}>{cue.text}</Text>
                {ru && <Text style={s.sub}>{ru}</Text>}
                <Text numberOfLines={1} style={{color: color.accent}}>
                  ▶ {clock(cue.start)} {v.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
