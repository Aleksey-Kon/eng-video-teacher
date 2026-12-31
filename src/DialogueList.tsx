import React, {useLayoutEffect, useRef, useState} from 'react';
import {Pressable, ScrollView, Text, View} from 'react-native';
import {clock, Pair} from './learning';
import {s, color} from './ui';

type Props = {
  active: number;
  pairs: Pair[];
  language: string;
  playing: boolean;
  seek: number;
  onJump: (index: number) => void;
  renderText: (index: number) => React.ReactNode;
};

// Measure only nearby dialogues. A long seek mounts a fresh window around the destination,
// so neither an average line height nor a delayed retry is needed.
export function DialogueList(props: Props) {
  const block = Math.floor(props.active / 24);
  return <Window key={block} {...props} />;
}

function Window({active, pairs, language, playing, seek, onJump, renderText}: Props) {
  const list = useRef<ScrollView>(null);
  const positions = useRef(new Map<number, number>());
  const start = Math.floor(active / 24) * 24;
  const [first, setFirst] = useState(Math.max(0, start - 4));
  const [limit, setLimit] = useState(Math.min(pairs.length, start + 28));
  const [ready, setReady] = useState(false);
  const [height, setHeight] = useState(0);
  const browsing = useRef(false);
  const current = useRef(active);
  current.current = active;
  function follow() {
    if (browsing.current || !height) return;
    const y = positions.current.get(current.current);
    if (y === undefined) return;
    list.current?.scrollTo({y: Math.max(0, y - 6), animated: false});
    setReady(true);
  }
  useLayoutEffect(() => {
    browsing.current = false;
    follow();
  }, [active, playing, height, seek]);
  return (
    <View style={{flex: 1}} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      {!!height && (
        <ScrollView
          ref={list}
          style={{opacity: ready ? 1 : 0}}
          contentContainerStyle={{
            paddingHorizontal: 12,
            gap: 5,
            paddingBottom: Math.max(0, height - 60),
          }}
          onContentSizeChange={follow}
          onScrollBeginDrag={() => {
            browsing.current = true;
          }}
          scrollEventThrottle={64}
          onScroll={({nativeEvent: e}) => {
            if (!browsing.current) return;
            if (e.contentOffset.y < 80 && first > 0) setFirst(Math.max(0, first - 16));
            if (e.contentOffset.y + height > e.contentSize.height - height && limit < pairs.length)
              setLimit(Math.min(pairs.length, limit + 16));
          }}
          maintainVisibleContentPosition={{minIndexForVisible: 0}}
        >
          {pairs.slice(first, limit).map((item, relative) => {
            const i = first + relative;
            return (
              <Pressable
                key={i}
                onLayout={({nativeEvent: e}) => {
                  positions.current.set(i, e.layout.y);
                  if (i === current.current) follow();
                }}
                onPress={() => onJump(i)}
                style={{
                  backgroundColor: i === active ? color.raised : color.bg,
                  padding: 13,
                  gap: 4,
                  borderRadius: 15,
                  borderLeftWidth: 3,
                  borderColor: i === active ? color.accent : 'transparent',
                }}
              >
                <Text style={[s.eyebrow, {color: i === active ? color.accent : color.dim}]}>
                  {clock(item.en.start)}
                  {i === active && language ? ' · ' + language.toUpperCase() : ''}
                </Text>
                {renderText(i)}
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}
