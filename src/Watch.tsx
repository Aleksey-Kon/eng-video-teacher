import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AppState,
  DeviceEventEmitter,
  FlatList,
  Pressable,
  Text,
  useWindowDimensions,
  View,
  ScrollView,
} from 'react-native';
import {
  Pause,
  Play,
  SkipBack,
  SkipForward,
  RotateCcw,
  SlidersHorizontal,
  ChevronLeft,
} from 'lucide-react-native';
import {
  align,
  clock,
  cueIndex,
  nextRepeat,
  repeatClip,
  sentences,
  Video,
  wordsOf,
} from './learning';
import {s, color, IconButton, OpenWord, Player, Caption, Header, Pill, warn} from './ui';
import type {Data} from './App';

type Props = {
  video: Video;
  repeat: boolean;
  data: Data;
  back: () => void;
  openWord: OpenWord;
  start?: number;
  save: (patch: Partial<Video>) => void;
  setPause: (pause: number) => void;
};
export function Watch({video: v, repeat, data, back, openWord, start, save, setPause}: Props) {
  const {width, height} = useWindowDimensions();
  const wide = width > height;
  const [dual, setDual] = useState(repeat);
  const [settings, showSettings] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [translation, showTranslation] = useState(data.showRu);
  const [speed, setSpeed] = useState(1);
  const initialTime = start ?? (v.position >= v.duration - 400 ? v.en[0]!.start : v.position);
  const [time, setTime] = useState(initialTime);
  const cues = useMemo(() => (dual ? sentences(v.en) : v.en), [v.en, dual]);
  const pairs = useMemo(() => align(cues, v.ru, v.offset), [cues, v.ru, v.offset]);
  const order = useMemo(() => data.order.toLowerCase().split(' → '), [data.order]);
  const [step, setStep] = useState(0);
  const [index, setIndex] = useState(Math.max(0, cueIndex(cues, initialTime)));
  const active = dual ? index : Math.max(0, cueIndex(cues, time));
  const pair = pairs[active]!;
  const upcoming = useMemo(
    () => (dual ? nextRepeat(pairs, order, index, step) : null),
    [dual, pairs, order, index, step],
  );
  const list = useRef<FlatList>(null);
  const pos = useRef(initialTime);
  const lastSave = useRef(initialTime);
  function clip(i: number, phase: number, serial: number) {
    return {...repeatClip(pairs[i]!, order[phase]!), serial, playing: true};
  }
  const [cmd, setCmd] = useState(() =>
    dual ? clip(index, 0, 1) : {serial: 1, start: initialTime, end: -1, lang: 'en', playing: true},
  );
  function pause() {
    setHidden(false);
    setCmd((old) => ({...old, playing: false}));
  }
  function jump(i: number, phase = 0, automatic = false) {
    const n = Math.max(0, Math.min(pairs.length - 1, i));
    setStep(phase);
    setIndex(n);
    const t = pairs[n]!.en.start;
    pos.current = t;
    setTime(t);
    setCmd((old) =>
      dual
        ? {...clip(n, phase, old.serial + 1), playing: !automatic || old.playing}
        : {serial: old.serial + 1, start: t, end: -1, lang: 'en', playing: true},
    );
  }
  function switchMode() {
    const t = dual ? pair.en.start : time;
    const next = dual ? v.en : sentences(v.en);
    const i = Math.max(0, cueIndex(next, t)),
      cue = next[i]!;
    const lang = dual ? 'en' : order[0]!;
    const ru = lang === 'ru' ? align([cue], v.ru, v.offset)[0]?.ru : null;
    setIndex(i);
    setStep(0);
    setDual(!dual);
    setTime(cue.start);
    setCmd({
      serial: cmd.serial + 1,
      start: ru?.start ?? cue.start,
      end: dual ? -1 : ru?.end ?? cue.end,
      lang,
      playing: true,
    });
  }
  function toggle() {
    if (cmd.playing) pause();
    else if (dual && time >= cmd.end - 30) jump(active, step);
    else if (!dual && time >= v.duration - 350) jump(0);
    else setCmd({...cmd, playing: true});
  }
  function seek(ratio: number) {
    const t = Math.floor(v.duration * ratio);
    if (dual) jump(cueIndex(cues, t));
    else {
      setTime(t);
      pos.current = t;
      setCmd({...cmd, start: t, serial: cmd.serial + 1});
    }
  }
  function word(w: string, i: number) {
    pause();
    const n = dual
      ? v.en.findIndex(
          (c) => c.start >= cues[i]!.start && c.start < cues[i]!.end && wordsOf(c.text).includes(w),
        )
      : i;
    openWord(w, v, n < 0 ? undefined : n);
  }
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('studyPlayback', (event) => {
      if (event.id !== v.id || event.serial !== cmd.serial) return;
      if (event.kind === 'error') {
        pause();
        warn('Ошибка плеера · ' + event.message);
        return;
      }
      if (event.kind === 'pause') {
        pause();
        return;
      }
      if (event.kind === 'advance' && upcoming) {
        jump(upcoming.row, upcoming.phase, true);
        return;
      }
      setTime(event.position);
      pos.current = dual ? pairs[index]!.en.start : event.position;
      if (Math.abs(pos.current - lastSave.current) > 10000) {
        save({position: pos.current});
        lastSave.current = pos.current;
      }
      if (event.kind === 'end' && cmd.playing) pause();
    });
    return () => sub.remove();
  }, [cmd, dual, pairs, index, upcoming]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        pause();
        save({position: pos.current});
      }
    });
    return () => {
      sub.remove();
      save({position: pos.current});
    };
  }, []);
  useEffect(() => {
    if (wide || settings) return;
    const scroll = () =>
      list.current?.scrollToIndex({index: active, animated: false, viewPosition: 0.22});
    scroll();
    // Virtualized rows need a second pass after the first approximate seek.
    const retry = setTimeout(scroll, 250);
    return () => clearTimeout(retry);
  }, [active, wide, settings, dual]);
  const [bar, setBar] = useState(1);
  const tools = (
    <View style={{gap: 10}}>
      <View style={s.wrap}>
        <Pill label={dual ? data.order : 'EN'} active onPress={switchMode} />
        <Pill
          label={translation ? 'Перевод ✓' : 'Перевод'}
          onPress={() => showTranslation(!translation)}
          active={translation}
        />
        <Pill
          label={speed + '×'}
          onPress={() =>
            setSpeed(
              speed === 1.5
                ? 0.6
                : speed === 0.6
                ? 0.8
                : speed === 0.8
                ? 1
                : speed === 1
                ? 1.25
                : 1.5,
            )
          }
        />
      </View>
      {dual && (
        <View style={s.wrap}>
          {[0, 500, 1000, 2000].map((ms) => (
            <Pill
              key={ms}
              label={ms ? ms / 1000 + ' с' : 'Без паузы'}
              active={data.pause === ms}
              onPress={() => setPause(ms)}
            />
          ))}
        </View>
      )}
      <Text style={s.sub}>Сопоставление русских фраз · {(v.offset / 1000).toFixed(2)} с</Text>
      <View style={s.wrap}>
        {[-250, 0, 250].map((delta) => (
          <Pill
            label={delta === 0 ? 'Сброс' : delta < 0 ? '−0,25 с' : '+0,25 с'}
            key={delta}
            onPress={() => {
              pause();
              save({offset: delta === 0 ? 0 : v.offset + delta});
            }}
          />
        ))}
      </View>
    </View>
  );
  const controls = (
    <View style={{gap: 4, paddingHorizontal: 14, paddingBottom: 8}}>
      <View style={s.row}>
        <Text style={s.sub}>{clock(time)}</Text>
        <Pressable
          style={{flex: 1, paddingVertical: 13}}
          onLayout={(e) => setBar(e.nativeEvent.layout.width)}
          onPress={(e) => seek(Math.min(1, Math.max(0, e.nativeEvent.locationX / bar)))}
        >
          <View
            pointerEvents="none"
            style={{height: 5, borderRadius: 4, backgroundColor: color.line}}
          >
            <View
              style={{
                width: Math.min(bar, (bar * time) / v.duration),
                height: 5,
                backgroundColor: color.accent,
                borderRadius: 4,
              }}
            />
          </View>
        </Pressable>
        <Text style={s.sub}>{clock(v.duration)}</Text>
      </View>
      <View style={[s.row, {justifyContent: 'space-between'}]}>
        <IconButton icon={RotateCcw} label="Повторить фразу" onPress={() => jump(active)} />
        <IconButton icon={SkipBack} label="Предыдущая фраза" onPress={() => jump(active - 1)} />
        <IconButton
          icon={cmd.playing ? Pause : Play}
          primary
          label={cmd.playing ? 'Пауза' : 'Смотреть'}
          onPress={toggle}
        />
        <IconButton icon={SkipForward} label="Следующая фраза" onPress={() => jump(active + 1)} />
        <IconButton
          icon={SlidersHorizontal}
          label="Параметры"
          onPress={() => showSettings(!settings)}
        />
      </View>
    </View>
  );
  const visible = dual || (time >= pair.en.start && time < pair.en.end);
  function renderText(i: number) {
    const p = pairs[i]!;
    return (
      <>
        <Caption text={p.en.text} vocab={data.vocab} size={data.size} onWord={(w) => word(w, i)} />
        {(translation || (dual && i === active && cmd.lang === 'ru')) && p.ru && (
          <Text style={[s.sub, {fontSize: data.size * 0.85, lineHeight: data.size * 1.24}]}>
            {p.ru.text}
          </Text>
        )}
      </>
    );
  }
  return (
    <View style={s.screen}>
      {!wide && (
        <Header title={v.name} back={back}>
          <Pill
            active
            label={
              dual ? cmd.lang.toUpperCase() + ' · ' + (step + 1) + '/' + order.length : 'EN / RU'
            }
            onPress={switchMode}
          />
        </Header>
      )}
      <Pressable
        onPress={() => {
          if (wide) {
            showSettings(false);
            setHidden(!hidden);
          } else toggle();
        }}
        style={{
          backgroundColor: 'black',
          height: wide ? '100%' : Math.min((width * 9) / 16, height * 0.36),
        }}
      >
        <Player
          style={{flex: 1}}
          command={JSON.stringify({
            ...cmd,
            id: v.id,
            uri: v.uri,
            speed,
            next: upcoming?.clip,
            pauseMs: data.pause,
          })}
        />
      </Pressable>
      {wide ? (
        <View
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            right: 0,
            justifyContent: 'space-between',
          }}
          pointerEvents="box-none"
        >
          <View
            style={[s.row, {padding: 8, opacity: hidden ? 0 : 1}]}
            pointerEvents={hidden ? 'none' : 'auto'}
          >
            <IconButton icon={ChevronLeft} label="Назад" onPress={back} />
            <Pill label={dual ? cmd.lang.toUpperCase() : 'EN / RU'} onPress={switchMode} />
          </View>
          <View style={{backgroundColor: '#0F0F19C9'}}>
            {settings ? (
              <ScrollView style={{maxHeight: 150, paddingHorizontal: 14}}>{tools}</ScrollView>
            ) : (
              visible && (
                <ScrollView style={{maxHeight: height * 0.4, paddingHorizontal: 18}}>
                  {renderText(active)}
                </ScrollView>
              )
            )}
            {!hidden && controls}
          </View>
        </View>
      ) : (
        <>
          {controls}
          {settings ? (
            <ScrollView contentContainerStyle={s.page}>{tools}</ScrollView>
          ) : (
            <FlatList
              ref={list}
              data={pairs}
              keyExtractor={(_, i) => String(i)}
              contentContainerStyle={{paddingHorizontal: 12, gap: 5, paddingBottom: 80}}
              onScrollToIndexFailed={(e) => {
                list.current?.scrollToOffset({
                  offset: e.averageItemLength * e.index,
                  animated: false,
                });
              }}
              renderItem={({index: i, item}) => (
                <Pressable
                  onPress={() => jump(i)}
                  style={{
                    backgroundColor: i === active ? color.raised : color.bg,
                    padding: 13,
                    gap: 4,
                    borderRadius: 15,
                    borderLeftWidth: 3,
                    borderColor: i === active && visible ? color.accent : 'transparent',
                  }}
                >
                  <Text style={[s.eyebrow, {color: i === active ? color.accent : color.dim}]}>
                    {clock(item.en.start)}{' '}
                    {dual && i === active ? ' · ' + cmd.lang.toUpperCase() : ''}
                  </Text>
                  {renderText(i)}
                </Pressable>
              )}
            />
          )}
        </>
      )}
    </View>
  );
}
