import { createContext, useContext, type ReactNode } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import type { Status } from '@open-autolog/shared';

export type IconName = keyof typeof Ionicons.glyphMap;

export interface Theme {
  dark: boolean;
  bg: string;
  surface: string;
  raised: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  onAccent: string;
  danger: string;
  status: Record<Status, { fg: string; bg: string }>;
}

const light: Theme = {
  dark: false,
  bg: '#F3F5F9',
  surface: '#FFFFFF',
  raised: '#E9EDF4',
  border: '#D5DBE6',
  text: '#101828',
  muted: '#5B6577',
  accent: '#1D4ED8',
  onAccent: '#FFFFFF',
  danger: '#C22F2F',
  status: {
    ok: { fg: '#11703F', bg: '#DDF3E6' },
    soon: { fg: '#8A5300', bg: '#FDECC8' },
    expired: { fg: '#A82222', bg: '#FBDCDC' },
    missing: { fg: '#4B5565', bg: '#E4E8EF' },
  },
};

const dark: Theme = {
  dark: true,
  bg: '#0B111C',
  surface: '#141C2B',
  raised: '#1D2738',
  border: '#2A3548',
  text: '#F1F4F9',
  muted: '#9AA6BA',
  accent: '#6EA1FF',
  onAccent: '#08152E',
  danger: '#FF7B7B',
  status: {
    ok: { fg: '#6FDDA0', bg: '#123524' },
    soon: { fg: '#FFC466', bg: '#3D2C0A' },
    expired: { fg: '#FF8C8C', bg: '#421818' },
    missing: { fg: '#A9B4C6', bg: '#232D3F' },
  },
};

const ThemeContext = createContext<Theme>(light);
export const useTheme = () => useContext(ThemeContext);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const scheme = useColorScheme();
  return <ThemeContext.Provider value={scheme === 'dark' ? dark : light}>{children}</ThemeContext.Provider>;
}

export function T({ children, muted, small, bold, style, numberOfLines, selectable }: { children: ReactNode; muted?: boolean; small?: boolean; bold?: boolean; style?: StyleProp<TextStyle>; numberOfLines?: number; selectable?: boolean }) {
  const t = useTheme();
  return (
    <Text numberOfLines={numberOfLines} selectable={selectable} style={[{ color: muted ? t.muted : t.text, fontSize: small ? 13 : 16, lineHeight: small ? 18 : 22, fontWeight: bold ? '700' : '400' }, style]}>
      {children}
    </Text>
  );
}

export function Screen({ children }: { children: ReactNode }) {
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 48, gap: 12 }} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

export function Header({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 6, gap: 4, minHeight: 52 }}>
      {onBack ? <IconButton icon="arrow-back" label="Back" onPress={onBack} /> : <View style={{ width: 8 }} />}
      <Text numberOfLines={1} style={{ flex: 1, color: t.text, fontSize: 22, fontWeight: '800' }}>
        {title}
      </Text>
      {right}
    </View>
  );
}

export function IconButton({ icon, label, onPress, color }: { icon: IconName; label: string; onPress: () => void; color?: string }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={6} style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, opacity: pressed ? 0.5 : 1 })}>
      <Ionicons name={icon} size={24} color={color ?? t.text} />
    </Pressable>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const t = useTheme();
  const base: ViewStyle = { backgroundColor: t.surface, borderRadius: 18, padding: 16, gap: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border };
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [base, style, pressed && { opacity: 0.7 }]}>
      {children}
    </Pressable>
  );
}

export function Button({ title, onPress, variant = 'secondary', icon, disabled, style }: { title: string; onPress: () => void; variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; icon?: IconName; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const bg = variant === 'primary' ? t.accent : variant === 'secondary' ? t.raised : 'transparent';
  const fg = variant === 'primary' ? t.onAccent : variant === 'danger' ? t.danger : variant === 'ghost' ? t.accent : t.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        { minHeight: 48, borderRadius: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 },
        variant === 'danger' && { borderWidth: 1, borderColor: t.danger },
        style,
      ]}
    >
      {icon && <Ionicons name={icon} size={20} color={fg} />}
      <Text style={{ color: fg, fontSize: 16, fontWeight: '700' }}>{title}</Text>
    </Pressable>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <T small bold muted>
        {label}
      </T>
      {children}
      {hint ? (
        <T small muted>
          {hint}
        </T>
      ) : null}
    </View>
  );
}

export function Input(props: TextInputProps) {
  const t = useTheme();
  return (
    <TextInput
      placeholderTextColor={t.muted}
      {...props}
      style={[{ minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, color: t.text, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16 }, props.multiline && { minHeight: 96, textAlignVertical: 'top' }, props.style]}
    />
  );
}

export function Chips<V extends string>({ value, options, onChange }: { value: V; options: readonly { value: V; label: string }[]; onChange: (v: V) => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="radio" accessibilityState={{ selected: on }} style={{ minHeight: 40, paddingHorizontal: 14, borderRadius: 20, justifyContent: 'center', backgroundColor: on ? t.accent : t.raised }}>
            <Text style={{ color: on ? t.onAccent : t.text, fontSize: 15, fontWeight: '600' }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---- dates ------------------------------------------------------------------

const toDate = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
};
const toDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function formatDay(day: string): string {
  return toDate(day).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** A date that opens the system date picker. `null` is allowed when `optional`. */
export function DateField({ value, onChange, optional, today }: { value: string | null; onChange: (day: string | null) => void; optional?: boolean; today: string }) {
  const t = useTheme();
  if (Platform.OS === 'ios') {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {value ? (
          <DateTimePicker value={toDate(value)} mode="date" display="compact" onChange={(_e, d) => d && onChange(toDay(d))} />
        ) : (
          <Button title="Set a date" icon="calendar-outline" onPress={() => onChange(today)} />
        )}
        {optional && value ? <Button title="Clear" variant="ghost" onPress={() => onChange(null)} /> : null}
      </View>
    );
  }
  const open = () =>
    DateTimePickerAndroid.open({
      value: toDate(value ?? today),
      mode: 'date',
      onChange: (e, d) => {
        if (e.type === 'set' && d) onChange(toDay(d));
      },
    });
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <Pressable onPress={open} accessibilityRole="button" style={{ flex: 1, minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Ionicons name="calendar-outline" size={20} color={t.muted} />
        <Text style={{ color: value ? t.text : t.muted, fontSize: 16 }}>{value ? formatDay(value) : 'No date'}</Text>
      </Pressable>
      {optional && value ? <Button title="Clear" variant="ghost" onPress={() => onChange(null)} /> : null}
    </View>
  );
}

// ---- status -----------------------------------------------------------------

const STATUS_ICON: Record<Status, IconName> = { ok: 'checkmark-circle', soon: 'time', expired: 'alert-circle', missing: 'help-circle' };

/** Colour, icon and words together, so the status never depends on colour alone. */
export function StatusPill({ status, text }: { status: Status; text: string }) {
  const t = useTheme();
  const c = t.status[status];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: c.bg, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5, alignSelf: 'flex-start' }}>
      <Ionicons name={STATUS_ICON[status]} size={15} color={c.fg} />
      <Text style={{ color: c.fg, fontSize: 13, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}

export function describeDays(status: Status, daysLeft: number | null): string {
  if (status === 'missing' || daysLeft == null) return 'Not added';
  if (daysLeft < 0) return daysLeft === -1 ? 'Expired yesterday' : `Expired ${-daysLeft} days ago`;
  if (daysLeft === 0) return 'Expires today';
  if (daysLeft === 1) return 'Expires tomorrow';
  if (status === 'soon') return `${daysLeft} days left`;
  return daysLeft > 60 ? `${Math.round(daysLeft / 30)} months left` : `${daysLeft} days left`;
}

// ---- numbers ----------------------------------------------------------------

export function formatMoney(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

/** "45", "45.5" or "1,234.56" to cents; null when empty or not a number. */
export function parseMoney(text: string): number | null {
  const clean = text.replace(/[^0-9.]/g, '');
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

export function parseWhole(text: string): number | null {
  const clean = text.replace(/[^0-9]/g, '');
  return clean ? Number(clean) : null;
}

export const formatNumber = (n: number) => n.toLocaleString();
