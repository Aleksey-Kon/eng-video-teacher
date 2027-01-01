import React from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  NativeModules,
  Pressable,
  StyleSheet,
  Switch,
  SwitchProps,
  Text,
  View,
  requireNativeComponent,
  ViewProps,
} from 'react-native';
import Svg, {Path, Circle, G, Rect, Defs, LinearGradient, Stop} from 'react-native-svg';
import {ArrowLeft, Check, LucideIcon} from 'lucide-react-native';
import {normalize, tokens, Status, Vocabulary, Video} from './learning';

export const native = NativeModules.Study as {
  pick(type: string): Promise<FileRef | null>;
  probe(uri: string): Promise<string>;
  prepare(json: string): Promise<string>;
  dictionary(): Promise<string>;
  read(): Promise<string | null>;
  write(json: string): Promise<boolean>;
  remove(id: string): Promise<boolean>;
  say(word: string): Promise<boolean>;
  exportAnki(notes: string, openInAnki: boolean): Promise<boolean>;
};
export type FileRef = {uri: string; name: string};
type PlayerProps = ViewProps & {command: string; timeline?: string};
const StudyVideo = requireNativeComponent<PlayerProps & {onStudyFirstFrame: () => void}>(
  'StudyVideo',
);

export function Player({
  command,
  timeline,
  cover,
  preload,
  ...container
}: PlayerProps & {cover?: string; preload?: boolean}) {
  const [ready, setReady] = React.useState(false);
  const firstFrame = React.useCallback(() => setReady(true), []);
  return (
    <View {...container} pointerEvents="none">
      <StudyVideo
        style={StyleSheet.absoluteFill}
        command={command}
        timeline={timeline}
        onStudyFirstFrame={firstFrame}
      />
      {preload ? (
        <View style={[StyleSheet.absoluteFill, {backgroundColor: color.bg}]} />
      ) : !ready ? (
        <View style={[StyleSheet.absoluteFill, s.center, {backgroundColor: color.panel}]}>
          {cover && (
            <Image
              source={{uri: cover}}
              style={[StyleSheet.absoluteFill, {opacity: 0.6}]}
              fadeDuration={0}
            />
          )}
          <ActivityIndicator color={color.white} size="large" />
        </View>
      ) : null}
    </View>
  );
}
export const appName = 'English Video Teacher';
export const warn = (e: unknown) =>
  Alert.alert(appName, e instanceof Error ? e.message : String(e));
export const speak = (word: string) => native.say(word).catch(warn);
export const color = {
  bg: '#0F0F19',
  panel: '#1C1C2C',
  raised: '#28273C',
  line: '#343249',
  white: '#F7F6FF',
  dim: '#ABAAC0',
  accent: '#B49AFF',
  purple: '#8154F6',
  known: '#54DDB0',
  hard: '#FFB263',
  new: '#FF787F',
};
const switchTrack = {false: '#51456E', true: color.purple};

export function AppSwitch(props: SwitchProps) {
  return <Switch {...props} thumbColor="#FFFFFF" trackColor={switchTrack} />;
}

export const labels = {known: 'Известно', hard: 'Сложно', new: 'Неизвестно'};
export const statuses = Object.keys(labels) as Status[];
export const s = StyleSheet.create({
  screen: {flex: 1, backgroundColor: color.bg},
  row: {flexDirection: 'row', alignItems: 'center', gap: 10},
  wrap: {flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap'},
  page: {padding: 20, gap: 18, paddingBottom: 36},
  card: {backgroundColor: color.panel, padding: 16, borderRadius: 20, gap: 12},
  title: {fontSize: 29, lineHeight: 36, fontWeight: '800', color: color.white, letterSpacing: -0.8},
  h: {color: color.white, fontSize: 19, fontWeight: '700'},
  text: {fontSize: 16, lineHeight: 23, color: color.white},
  sub: {fontSize: 14, lineHeight: 21, color: color.dim},
  eyebrow: {
    color: color.accent,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.6,
    textTransform: 'uppercase',
  },
  center: {alignItems: 'center', justifyContent: 'center'},
  icon: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: color.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    backgroundColor: color.purple,
    padding: 15,
    borderRadius: 16,
    minHeight: 52,
  },
  pill: {
    minHeight: 39,
    borderRadius: 13,
    paddingHorizontal: 14,
    paddingVertical: 9,
    justifyContent: 'center',
    backgroundColor: color.panel,
  },
  shade: {flex: 1, backgroundColor: '#05050CCA', justifyContent: 'flex-end'},
  sheet: {
    backgroundColor: color.panel,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '92%',
  },
});
export function IconButton({
  icon: Icon,
  onPress,
  label,
  primary = false,
}: {
  icon: LucideIcon;
  onPress: () => void;
  label: string;
  primary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({pressed}) => [
        s.icon,
        primary && {backgroundColor: color.purple},
        pressed && {opacity: 0.6},
      ]}
    >
      <Icon size={22} color={color.white} />
    </Pressable>
  );
}
export function Button({
  title,
  onPress,
  icon: Icon,
  secondary = false,
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  icon?: LucideIcon;
  secondary?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      onPress={onPress}
      style={({pressed}) => [
        s.btn,
        secondary && {backgroundColor: color.raised},
        {opacity: disabled ? 0.4 : pressed ? 0.72 : 1},
      ]}
    >
      {Icon && <Icon size={20} color={color.white} />}
      <Text style={[s.text, {fontWeight: '700', flexShrink: 1}]}>{title}</Text>
    </Pressable>
  );
}
export function Pill({
  label,
  active = false,
  onPress,
  tint = color.accent,
}: {
  label: string;
  active?: boolean;
  onPress: () => void;
  tint?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[s.pill, {backgroundColor: active ? tint + '28' : color.raised}]}
    >
      <Text style={{fontWeight: '600', color: active ? tint : color.dim}}>{label}</Text>
    </Pressable>
  );
}
export function Header({
  title,
  back,
  children,
}: {
  title: string;
  back: () => void;
  children?: React.ReactNode;
}) {
  return (
    <View style={[s.row, {paddingHorizontal: 16, paddingVertical: 10}]}>
      <IconButton icon={ArrowLeft} label="Назад" onPress={back} />
      <Text numberOfLines={1} style={[s.h, {flex: 1}]}>
        {title}
      </Text>
      {children}
    </View>
  );
}
export type OpenWord = (word: string, video?: Video, index?: number) => void;
export function Caption({
  text,
  vocab,
  onWord,
  size = 20,
}: {
  text: string;
  vocab: Vocabulary;
  onWord: (w: string) => void;
  size?: number;
}) {
  return (
    <Text
      style={{
        fontSize: size,
        lineHeight: Math.round(size * 1.48),
        fontWeight: '600',
        color: color.white,
      }}
    >
      {tokens(text).map((token, i) => {
        if (i % 2 === 0) return token;
        const w = normalize(token),
          status = vocab[w]?.status;
        return (
          <Text
            key={i}
            onPress={() => onWord(w)}
            style={{color: status ? color[status] : color.white}}
          >
            {token}
          </Text>
        );
      })}
    </Text>
  );
}
export function StatusRow({status, onChange}: {status?: Status; onChange: (x?: Status) => void}) {
  return (
    <View style={s.wrap}>
      {statuses.map((x) => (
        <Pressable
          key={x}
          onPress={() => onChange(x === status ? undefined : x)}
          style={[
            s.row,
            {
              gap: 5,
              backgroundColor: color[x] + '17',
              padding: 10,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: x === status ? color[x] : 'transparent',
            },
          ]}
        >
          {x === status ? (
            <Check color={color[x]} size={14} />
          ) : (
            <View style={{backgroundColor: color[x], width: 7, height: 7, borderRadius: 5}} />
          )}
          <Text style={{color: color[x], fontWeight: '600'}}>{labels[x]}</Text>
        </Pressable>
      ))}
    </View>
  );
}
export function Illustration() {
  return (
    <Svg width="100%" height={218} viewBox="0 0 340 220">
      <Defs>
        <LinearGradient id="sky" x1="0%" y1="0%" x2="95%" y2="100%">
          <Stop offset="0" stopColor="#7547EA" />
          <Stop offset="1" stopColor="#FFB5B4" />
        </LinearGradient>
      </Defs>
      <Circle cx="170" cy="112" r="104" fill="#19172D" />
      <G transform="rotate(-10 170 110)">
        <Rect
          x="61"
          y="42"
          width="211"
          height="135"
          rx="18"
          fill="#41316C"
          stroke="#6747AE"
          strokeWidth="2"
        />
      </G>
      <G transform="rotate(5 170 110)">
        <Rect
          x="68"
          y="49"
          width="212"
          height="132"
          rx="18"
          fill="#211D3D"
          stroke="#9D84F4"
          strokeWidth="2"
        />
        <Rect x="76" y="57" width="196" height="116" rx="12" fill="url(#sky)" />
        <Circle cx="225" cy="90" r="18" fill="#FFE3C4" />
        <Path d="M76 141L119 97 155 134 206 105 272 147V156H76Z" fill="#684799" />
        <Path
          d="M76 156L135 130 170 149 231 115 272 133V161Q272 173 260 173H88Q76 173 76 161Z"
          fill="#362754"
        />
        <Circle cx="174" cy="113" r="27" fill="#FAF7FF" />
        <Path d="M168 101L186 113 168 125Z" fill="#7945E9" />
      </G>
      <G transform="rotate(-7 91 151)">
        <Path
          d="M56 133H118Q129 133 129 144V167Q129 178 118 178H85L68 190V178H56Q45 178 45 167V144Q45 133 56 133"
          fill="#BDA9FF"
        />
        <Path d="M59 149H115M59 161H96" stroke="#362754" strokeWidth="5" strokeLinecap="round" />
      </G>
      <Path
        d="M287 28Q288 44 304 45Q288 47 287 63Q285 47 270 45Q285 44 287 28M42 70Q43 80 53 81Q43 82 42 92Q41 82 31 81Q41 80 42 70"
        fill="#C5AEFF"
      />
    </Svg>
  );
}
