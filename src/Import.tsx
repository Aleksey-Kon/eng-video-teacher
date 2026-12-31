import React, {useEffect, useState} from 'react';
import {
  View,
  Text,
  ScrollView,
  ActivityIndicator,
  DeviceEventEmitter,
  Pressable,
} from 'react-native';
import {Plus, ChevronDown, FileVideo, Check, FolderOpen} from 'lucide-react-native';
import {FileRef, s, native, Button, Header, color, warn} from './ui';
import {Video, parseSrt, clock} from './learning';

type Track = {index: number; lang: string; title: string; type: string; codec: string};
type Info = FileRef & {tracks: Track[]; duration: number};
const fields = {
  enAudio: 'Аудио · English',
  ruAudio: 'Аудио · Русский',
  enText: 'Субтитры · English',
  ruText: 'Субтитры · Русский',
};
type Key = keyof typeof fields;
type Choices = Partial<Record<Key, number | FileRef>>;
const keys = Object.keys(fields) as Key[];
const options = (info: Info, key: Key) =>
  info.tracks.filter((t) =>
    key.endsWith('Audio')
      ? t.type === 'audio'
      : t.type === 'subtitle' &&
        ['subrip', 'ass', 'ssa', 'mov_text', 'webvtt', 'text', 'srt'].includes(t.codec),
  );
const label = (t: Track) =>
  [t.lang?.toUpperCase(), t.title, t.codec.toUpperCase(), '#' + t.index]
    .filter(Boolean)
    .join(' · ');
export function Import({
  back,
  complete,
  busy,
  setBusy,
}: {
  back: () => void;
  complete: (v: Video) => void;
  busy: boolean;
  setBusy: (b: boolean) => void;
}) {
  const [info, setInfo] = useState<Info>();
  const [choices, setChoices] = useState<Choices>({});
  const [expanded, expand] = useState<Key>();
  const [progress, setProgress] = useState(0);
  const [probing, setProbing] = useState(false);
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('importProgress', setProgress);
    return () => sub.remove();
  }, []);
  async function choose() {
    try {
      const file = await native.pick('video/*');
      if (!file) return;
      setProbing(true);
      const result: Info = {...file, ...JSON.parse(await native.probe(file.uri))};
      const next: Choices = {};
      for (const key of keys) {
        const first = options(result, key).find((t) =>
          t.lang?.toLowerCase().startsWith(key.slice(0, 2)),
        );
        if (first) next[key] = first.index;
      }
      setInfo(result);
      setChoices(next);
      expand(undefined);
    } catch (e) {
      warn(e);
    } finally {
      setProbing(false);
    }
  }
  function update(key: Key, choice: number | FileRef) {
    setChoices({...choices, [key]: choice});
    expand(undefined);
  }
  async function external(key: Key) {
    try {
      const file = await native.pick('*/*');
      if (file) update(key, file);
    } catch (e) {
      warn(e);
    }
  }
  async function save() {
    if (!info || busy) return;
    setBusy(true);
    setProgress(0);
    try {
      const data = JSON.parse(
        await native.prepare(JSON.stringify({...choices, uri: info.uri, duration: info.duration})),
      );
      const en = parseSrt(data.en),
        ru = parseSrt(data.ru);
      if (!en.length || !ru.length) {
        await native.remove(data.id);
        throw Error('В одной из дорожек нет текста');
      }
      complete({
        id: data.id,
        name: info.name.replace(/\.[^.]+$/, '').replace(/[._]/g, ' '),
        duration: info.duration || en[en.length - 1]!.end,
        position: 0,
        offset: 0,
        cover: data.cover,
        uri: info.uri,
        en,
        ru,
      });
    } catch (e) {
      warn(e);
    } finally {
      setBusy(false);
    }
  }
  const valid =
    keys.every((k) => choices[k] !== undefined) &&
    ['Audio', 'Text'].every((kind) => {
      const value = (k: Key) => {
        const t = choices[k];
        return typeof t === 'number' ? t : t?.uri;
      };
      return value(('en' + kind) as Key) !== value(('ru' + kind) as Key);
    });
  if (busy || probing)
    return (
      <View style={[s.screen, s.page, s.center]}>
        <ActivityIndicator size="large" color={color.accent} />
        <Text style={s.h}>
          {probing ? 'Читаем дорожки…' : 'Подготовка видео · ' + progress + '%'}
        </Text>
        <Text style={[s.sub, {textAlign: 'center'}]}>
          Оставьте приложение открытым. Подготовка звука и субтитров может занять несколько минут.
        </Text>
      </View>
    );
  return (
    <View style={s.screen}>
      <Header title="Добавить видео" back={back} />
      <ScrollView contentContainerStyle={s.page}>
        <Pressable onPress={choose} style={[s.card, s.row]}>
          <FileVideo color={color.accent} />
          <View style={{flex: 1}}>
            <Text style={s.text} numberOfLines={2}>
              {info?.name ?? 'Выбрать видео'}
            </Text>
            <Text style={s.sub}>
              {info ? clock(info.duration) + '  ·  Заменить файл' : 'MKV или MP4 на устройстве'}
            </Text>
          </View>
          <FolderOpen color={color.dim} />
        </Pressable>
        {!info ? (
          <Text style={s.sub}>
            Выберите фильм с русской и английской озвучкой и субтитрами. Недостающие дорожки можно
            добавить из файлов.
          </Text>
        ) : (
          <>
            {keys.map((key) => {
              const current = choices[key],
                items = options(info, key);
              return (
                <View key={key} style={{gap: 8}}>
                  <Text style={s.eyebrow}>{fields[key]}</Text>
                  <Pressable
                    style={[s.card, s.row]}
                    onPress={() => expand(expanded === key ? undefined : key)}
                  >
                    <Text style={[s.text, {flex: 1}]}>
                      {typeof current === 'number'
                        ? label(items.find((t) => t.index === current)!)
                        : current?.name ?? 'Добавить из файла'}
                    </Text>
                    <ChevronDown color={color.dim} />
                  </Pressable>
                  {expanded === key && (
                    <View style={s.card}>
                      <Button
                        title={key.endsWith('Text') ? 'Файл SRT, ASS или VTT' : 'Аудиофайл'}
                        secondary
                        icon={Plus}
                        onPress={() => external(key)}
                      />
                      {items.map((t) => (
                        <Pressable
                          key={t.index}
                          style={[s.row, {paddingVertical: 9}]}
                          onPress={() => update(key, t.index)}
                        >
                          <Text style={[s.text, {flex: 1}]}>{label(t)}</Text>
                          {t.index === current && <Check color={color.accent} />}
                        </Pressable>
                      ))}
                    </View>
                  )}
                </View>
              );
            })}
            <Text style={s.sub}>
              {valid
                ? 'Звук займёт около ' +
                  Math.ceil(info.duration * 0.000024) +
                  ' МБ. Видео останется в исходной папке.'
                : 'Выберите разные дорожки для двух языков.'}
            </Text>
            <Button title="Добавить в видеотеку" icon={Plus} onPress={save} disabled={!valid} />
          </>
        )}
      </ScrollView>
    </View>
  );
}
