/**
 * Selectoare native ale browserului: pe iPhone (Safari) deschid rotițele pentru oră
 * și calendarul pentru dată, exact ca în aplicațiile Apple.
 */
import type { CSSProperties, ReactNode } from 'react';
import { colors, fonts, radius } from './theme';

const base: CSSProperties = {
  fontFamily: fonts.sans,
  fontSize: 16, // ≥16 px: Safari nu mai face zoom la atingere
  color: colors.ink,
  background: colors.surface,
  border: `1px solid ${colors.divider}`,
  borderRadius: radius.sm,
  padding: '12px 14px',
  minHeight: 46,
  width: '100%',
  boxSizing: 'border-box',
  WebkitAppearance: 'none',
  appearance: 'none',
  textAlign: 'left',
};

export function TimeField({ value, onChange, label }: { value: string | null; onChange: (v: string | null) => void; label: string }) {
  return (
    <input
      type="time"
      lang="ro-RO"
      step={300}
      value={value ?? ''}
      aria-label={label}
      onChange={(e) => onChange(e.target.value ? e.target.value.slice(0, 5) : null)}
      style={{ ...base, color: value ? colors.ink : colors.faint }}
    />
  );
}

/** Suprapune un selector de dată invizibil peste conținutul dat (atingere = calendarul nativ). */
export function DateOverlay({ value, onChange, label, children }: { value: string; onChange: (v: string) => void; label: string; children: ReactNode }) {
  return (
    <div style={{ position: 'relative', flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 44 }}>
      {children}
      <input
        type="date"
        lang="ro-RO"
        value={value}
        aria-label={label}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%', height: '100%', cursor: 'pointer', fontSize: 16 }}
      />
    </div>
  );
}
