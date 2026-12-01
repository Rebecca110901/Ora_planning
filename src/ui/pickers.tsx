/**
 * Varianta nativă (build iOS): câmp de oră text, cu normalizare.
 * La trecerea pe aplicația nativă se înlocuiește cu selectorul nativ iOS.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { TextInput, View } from 'react-native';
import { normalizeTime } from '@/domain/tasks';
import { colors, fonts, radius } from './theme';

export function TimeField({ value, onChange, label }: { value: string | null; onChange: (v: string | null) => void; label: string }) {
  const [text, setText] = useState(value ?? '');
  useEffect(() => setText(value ?? ''), [value]);
  return (
    <TextInput
      value={text}
      onChangeText={setText}
      onBlur={() => onChange(text.trim() ? normalizeTime(text) : null)}
      placeholder="HH:MM"
      placeholderTextColor={colors.faint}
      inputMode="numeric"
      accessibilityLabel={label}
      style={{ fontFamily: fonts.sans, fontSize: 16, color: colors.ink, borderWidth: 1, borderColor: colors.divider, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 12, backgroundColor: colors.surface }}
    />
  );
}

export function DateOverlay({ children }: { value: string; onChange: (v: string) => void; label: string; children: ReactNode }) {
  return <View style={{ flex: 1, alignItems: 'center' }}>{children}</View>;
}
