import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AppState,
  DeviceEventEmitter,
  Pressable,
  Switch,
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
import {align, clock, dialogueIndex, repeatTimeline, sentences, Video, wordsOf} from './learning';
import {DialogueList} from './DialogueList';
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
  setRepeat: (repeat: boolean) => void;
};

const captionModes = ['EN + RU', 'EN', 'RU', 'Выкл'] as const;
type CaptionsMode = (typeof captionModes)[number];
type Progress = {serial: number; cursor: number; position: number};

export function Watch({
  video: v,
  repeat: dual,
  data,
  back,
  openWord,
  start,
  save,
  setPause,
  setRepeat,
}: Props) {
  const {width, height, fontScale} = useWindowDimensions();
  const wide = width > height;
  const [settings, showSettings] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [captions, setCaptions] = useState<CaptionsMode>(data.showRu ? 'EN + RU' : 'EN');
  const [speed, setSpeed] = useState(1);
  const initialTime = start ?? (v.position >= v.duration - 400 ? 0 : v.position);
  const phrases = useMemo(() => sentences(v.en), [v.en]);
  const cues = dual ? phrases : v.en;
  const pairs = useMemo(() => align(cues, v.ru, v.offset), [cues, v.ru, v.offset]);
  const order = useMemo(() => data.order.toLowerCase().split(' → '), [data.order]);
  const timeline = useMemo(() => (dual ? repeatTimeline(pairs, order) : []), [dual, pairs, order]);
  const schedule = useMemo(() => (dual ? JSON.stringify(timeline) : undefined), [dual, timeline]);
  // Commands carry a manual seek generation. Regular time updates never seek the player.
  const [cmd, setCmd] = useState(() => ({
    serial: 1,
    playing: true,
    start: initialTime,
    cursor: dual ? dialogueIndex(phrases, initialTime) * order.length : -1,
  }));
  const [progress, setProgress] = useState<Progress>();
  const fresh = progress?.serial === cmd.serial ? progress : undefined;
  const cursor = dual ? Math.max(0, fresh?.cursor ?? cmd.cursor) : -1;
  const clip = timeline[cursor];
  const time = fresh?.position ?? clip?.start ?? cmd.start;
  const active = dual ? Math.floor(cursor / order.length) : dialogueIndex(cues, time);
  const pair = pairs[active]!;
  const pos = useRef(initialTime);
  const lastSave = useRef(initialTime);
  const [bar, setBar] = useState(1);

  function pause() {
    setHidden(false);
    setCmd((old) => (old.playing ? {...old, playing: false} : old));
  }
  function move(t: number, repeat: boolean, playing: boolean, at?: number) {
    const row = at ?? dialogueIndex(phrases, t);
    const position = repeat ? phrases[row]!.start : t;
    pos.current = position;
    setCmd((old) => ({
      serial: old.serial + 1,
      start: position,
      cursor: repeat ? row * order.length : -1,
      playing,
    }));
  }
  function jump(i: number) {
    const row = Math.min(Math.max(0, i), pairs.length - 1);
    move(pairs[row]!.en.start, dual, true, row);
  }
  function switchMode() {
    const anchor = dual ? pair.en.start : time;
    move(anchor, !dual, cmd.playing);
    setRepeat(!dual);
    showSettings(false);
  }
  function toggle() {
    if (cmd.playing) pause();
    else if (clip && time >= clip.end - 30) jump(active);
    else if (!dual && time >= v.duration - 350) jump(0);
    else setCmd((old) => ({...old, playing: true}));
  }
  function seek(ratio: number) {
    move(Math.round(v.duration * ratio), dual, cmd.playing);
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
    const sub = DeviceEventEmitter.addListener(
      'studyPlayback',
      (event: Progress & {kind: string; id: string; message?: string}) => {
        if (event.id !== v.id || event.serial !== cmd.serial) return;
        if (event.kind === 'error') {
          pause();
          warn('Ошибка плеера · ' + event.message);
          return;
        }
        const row = Math.floor(event.cursor / order.length);
        if (dual && !phrases[row]) return;
        pos.current = dual ? phrases[row]!.start : event.position;
        setProgress({serial: event.serial, cursor: event.cursor, position: event.position});
        if (Math.abs(pos.current - lastSave.current) > 10000 || event.kind === 'end') {
          save({position: pos.current});
          lastSave.current = pos.current;
        }
        if (event.kind === 'pause' || event.kind === 'end') pause();
      },
    );
    return () => sub.remove();
  }, [cmd.serial, dual, v.id, phrases, order]);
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
  const captionChoices = (
    <View style={s.wrap}>
      {captionModes.map((label) => (
        <Pill
          key={label}
          label={label}
          active={captions === label}
          onPress={() => setCaptions(label)}
        />
      ))}
    </View>
  );
  const repeatSwitch = (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={'Повтор фраз, ' + data.order}
      accessibilityState={{checked: dual}}
      onPress={switchMode}
      style={[
        s.row,
        {
          backgroundColor: color.panel,
          borderRadius: 14,
          minHeight: 44,
          paddingLeft: 12,
          paddingRight: 6,
          paddingVertical: 4,
          gap: 6,
        },
      ]}
    >
      <View>
        <Text style={{color: color.white, fontWeight: '700', fontSize: 13}}>Повтор фраз</Text>
        <Text style={{color: dual ? color.accent : color.dim, fontSize: 12}}>{data.order}</Text>
      </View>
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
        <Switch
          value={dual}
          trackColor={{false: color.line, true: color.purple}}
          thumbColor={color.white}
        />
      </View>
    </Pressable>
  );
  const tools = (
    <View style={{gap: 12}}>
      <Text style={s.sub}>Субтитры</Text>
      {captionChoices}
      <View style={s.wrap}>
        <Text style={s.sub}>Скорость</Text>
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
            onPress={() => save({offset: delta === 0 ? 0 : v.offset + delta})}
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
  const language = clip?.lang ?? '';
  function renderText(i: number) {
    const p = pairs[i]!;
    return (
      <>
        {captions !== 'RU' && (
          <Caption
            text={p.en.text}
            vocab={data.vocab}
            size={data.size}
            onWord={(w) => word(w, i)}
          />
        )}
        {captions !== 'EN' && (p.ru || captions === 'RU') && (
          <Text
            style={[
              captions === 'RU' ? s.text : s.sub,
              {fontSize: data.size * (captions === 'RU' ? 1 : 0.85), lineHeight: data.size * 1.35},
            ]}
          >
            {p.ru?.text ?? '—'}
          </Text>
        )}
      </>
    );
  }
  // Keep the measured rows intact on progress ticks. Changing the clock alone must never
  // rebuild the transcript (or its hundreds of tappable text spans).
  const transcript = useMemo(
    () => (
      <DialogueList
        key={[dual, width, fontScale, captions, v.offset, data.size].join('-')}
        pairs={pairs}
        active={active}
        language={language}
        playing={cmd.playing}
        seek={cmd.serial}
        onJump={jump}
        renderText={renderText}
      />
    ),
    [
      dual,
      width,
      fontScale,
      captions,
      v,
      data.size,
      data.vocab,
      pairs,
      active,
      language,
      cmd.playing,
      cmd.serial,
    ],
  );
  return (
    <View style={s.screen}>
      {!wide && (
        <Header title={v.name} back={back}>
          {repeatSwitch}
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
          timeline={schedule}
          command={JSON.stringify({
            ...cmd,
            id: v.id,
            uri: v.uri,
            speed,
            lang: 'en',
            end: -1,
            pauseMs: data.pause,
          })}
        />
        {dual && !hidden && (
          <Text
            pointerEvents="none"
            style={[
              s.eyebrow,
              {
                position: 'absolute',
                right: 12,
                top: 10,
                backgroundColor: '#100F20CB',
                padding: 8,
                borderRadius: 10,
              },
            ]}
          >
            {language.toUpperCase()} · {(cursor % order.length) + 1}/{order.length}
          </Text>
        )}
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
            {repeatSwitch}
          </View>
          <View style={{backgroundColor: '#0F0F19C9'}}>
            {settings ? (
              <ScrollView style={{maxHeight: height * 0.4, paddingHorizontal: 14}}>
                {tools}
              </ScrollView>
            ) : (
              visible &&
              captions !== 'Выкл' && (
                <ScrollView
                  key={active + '-' + captions}
                  style={{maxHeight: height * 0.42, paddingHorizontal: 18}}
                >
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
            captions !== 'Выкл' && transcript
          )}
        </>
      )}
    </View>
  );
}
