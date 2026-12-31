import React, {useMemo, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Switch,
  Text,
  View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {Download, ExternalLink, X} from 'lucide-react-native';
import {ankiNotes, Video, Vocabulary, withAnkiExamples} from './learning';
import {offline} from './dictionary';
import {Button, color, IconButton, native, s, warn} from './ui';

type Props = {words: string[]; vocab: Vocabulary; videos: Video[]; close: () => void};

export function AnkiExport({words, vocab, videos, close}: Props) {
  const [busy, setBusy] = useState(false);
  const [examples, setExamples] = useState(true);
  const notes = useMemo(() => ankiNotes(words, vocab, offline), [words, vocab]);
  const skipped = words.length - notes.length;
  const cancel = () => {
    if (!busy) close();
  };
  async function send(openInAnki: boolean) {
    if (busy || !notes.length) return;
    setBusy(true);
    try {
      const cards = examples ? withAnkiExamples(notes, videos) : notes;
      const ok = await native.exportAnki(JSON.stringify(cards), openInAnki);
      if (!ok) return;
      close();
      if (!openInAnki) Alert.alert('Колода сохранена', 'Откройте файл .apkg в Anki или AnkiDroid.');
    } catch (error) {
      warn(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal transparent visible onRequestClose={cancel} animationType="slide">
      <SafeAreaView style={s.shade}>
        <Pressable style={{flex: 1}} onPress={cancel} />
        <View style={s.sheet}>
          <ScrollView contentContainerStyle={s.page}>
            <View style={s.row}>
              <Text style={[s.title, {flex: 1}]}>Экспорт в Anki</Text>
              <IconButton icon={X} label="Закрыть" onPress={cancel} />
            </View>
            <Text style={s.h}>Карточек из текущего списка · {notes.length}</Text>
            {!!skipped && (
              <Text style={[s.sub, {color: color.hard}]}>
                Без перевода · {skipped}. Эти слова пропускаются. Перевод можно добавить в карточке
                слова.
              </Text>
            )}
            {!!notes.length && (
              <>
                <View style={[s.card, {backgroundColor: color.raised, gap: 6}]}>
                  <Text style={s.eyebrow}>eng-video-teacher · EN → RU</Text>
                  <Text style={s.h}>{notes[0]!.word}</Text>
                  <Text style={s.text}>{notes[0]!.translation}</Text>
                </View>
                {!!videos.length && (
                  <View style={s.row}>
                    <Text style={[s.text, {flex: 1}]}>Примеры из субтитров</Text>
                    <Switch
                      accessibilityLabel="Примеры из субтитров"
                      value={examples}
                      disabled={busy}
                      onValueChange={setExamples}
                      trackColor={{true: color.purple}}
                    />
                  </View>
                )}
                {busy && <ActivityIndicator color={color.accent} />}
                <Button
                  title="Открыть в AnkiDroid"
                  icon={ExternalLink}
                  disabled={busy}
                  onPress={() => send(true)}
                />
                <Button
                  title="Сохранить файл .apkg"
                  secondary
                  icon={Download}
                  disabled={busy}
                  onPress={() => send(false)}
                />
              </>
            )}
          </ScrollView>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
