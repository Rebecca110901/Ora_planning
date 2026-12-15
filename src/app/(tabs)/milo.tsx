/**
 * Milo — conversație reală cu agentul: acțiuni validate, propuneri cu confirmare, undo, cost vizibil.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { ArrowUp, Brain, Check, MessageSquarePlus, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { miloClient, verifyAccessCode } from '@/data/miloClient';
import { getAccessCode, setAccessCode } from '@/data/secret';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { conversationMessages, ensureMainConversation, monthSpend, resolveAll, usageCost, resolveProposal, runTurn, SESSION_GAP_MS, startNewConversation } from '@/domain/milo/agent';
import { addDays, toLocalDate, toLocalTime } from '@/domain/time';
import { longDate, weekdayName } from '@/ui/format';
import type { ActionProposal, Message } from '@/domain/types';
import { MiloAvatar } from '@/ui/brand';
import { Button, T } from '@/ui/components';
import { useTaskSheet } from '@/ui/TaskSheet';
import { colors, fonts, hairline, maxContentWidth, radius, space } from '@/ui/theme';

const SUGGESTIONS = ['Ce am azi?', 'Găsește-mi o oră liberă mâine pentru studiu', 'Mâine cumpăr detergent și gătesc la 18:00', 'Cum arată săptămâna mea?'];

export default function MiloScreen() {
  const store = useStore();
  const profile = useProfile();
  const insets = useSafeAreaInsets();
  const { notify, checkOverlaps } = useTaskSheet();
  const allMessages = useCollection('messages');
  const conversations = useCollection('conversations');
  const conv = conversations.find((c) => c.context === 'main');
  const messages = conv ? conversationMessages(store, conv.id) : [];
  const [code, setCode] = useState<string | null>(() => getAccessCode());
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [showUsage, setShowUsage] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const { draft } = useLocalSearchParams<{ draft?: string }>();
  useEffect(() => {
    if (draft) setText(draft);
  }, [draft]);
  const spent = monthSpend(allMessages, new Date(), profile.timezone);

  useEffect(() => {
    if (!conv) ensureMainConversation(store).catch(() => undefined);
  }, [conv, store]);
  useEffect(() => {
    const id = setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(id);
  }, [messages.length, sending]);

  const send = async (value?: string) => {
    const v = (value ?? text).trim();
    if (!v || sending || !conv) return;
    setText('');
    setBanner(null);
    setSending(true);
    try {
      await runTurn({ store, profile, client: miloClient, conversationId: conv.id, text: v });
      if (!getAccessCode()) setCode(null);
    } catch (e) {
      setBanner((e as Error).message);
      setText(v);
    } finally {
      setSending(false);
    }
  };

  const decide = async (m: Message, p: ActionProposal, accept: boolean) => {
    try {
      const r = await resolveProposal(store, profile, m.id, p.id, accept);
      if (r.proposal.status === 'confirmed') { notify('Făcut.', r.actionId); if (r.actionId) checkOverlaps(r.actionId); }
      else if (r.proposal.status === 'failed') notify(r.proposal.error ?? 'Nu s-a putut executa.');
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const decideAll = async (m: Message, accept: boolean) => {
    try {
      const rs = await resolveAll(store, profile, m.id, accept);
      const failed = rs.filter((r) => r.proposal.status === 'failed');
      if (!accept) notify('Nimic schimbat.');
      else if (failed.length) notify(`${rs.length - failed.length} făcute, ${failed.length} nu s-au putut: ${failed[0].proposal.error ?? ''}`);
      else notify(rs.length === 1 ? 'Făcut.' : `Făcut · ${rs.length} modificări.`);
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const undoProposals = async (m: Message) => {
    try {
      const ids = (m.proposals ?? []).filter((p) => p.status === 'confirmed').flatMap((p) => p.actionIds ?? (p.actionId ? [p.actionId] : []));
      for (const id of [...ids].reverse()) await store.undo(id);
      await store.commit({ actor: 'user', kind: 'chat.proposal', description: 'Propuneri anulate', ops: [{ type: 'patch', collection: 'messages', id: m.id, changes: { proposals: (m.proposals ?? []).map((p) => (p.status === 'confirmed' ? { ...p, status: 'rejected' as const, error: 'anulat' } : p)) } }] });
      notify('Anulat.');
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const undoMessage = async (m: Message) => {
    try {
      for (const id of [...m.actionIds].reverse()) await store.undo(id);
      notify('Am anulat modificările lui Milo din acest mesaj.');
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const tz = profile.timezone;
  const today = toLocalDate(new Date(), tz);
  const dayLabel = (d: string) => (d === today ? 'Azi' : d === addDays(today, -1) ? 'Ieri' : `${weekdayName(d)}, ${longDate(d)}`);
  /** Separator înaintea unui mesaj: zi nouă sau conversație nouă (pauză > 3 ore / „Conversație nouă”). */
  const separator = (i: number) => {
    const m = messages[i];
    const prev = messages[i - 1];
    const d = toLocalDate(new Date(m.createdAt), tz);
    if (!prev || toLocalDate(new Date(prev.createdAt), tz) !== d) return dayLabel(d);
    const cut = conv?.historyFrom;
    if ((cut && prev.createdAt < cut && m.createdAt >= cut) || Date.parse(m.createdAt) - Date.parse(prev.createdAt) > SESSION_GAP_MS) return `Conversație nouă · ${toLocalTime(new Date(m.createdAt), tz)}`;
    return null;
  };
  const lastMsg = messages[messages.length - 1];
  const canStartNew = !!conv && !!lastMsg && (!conv.historyFrom || lastMsg.createdAt > conv.historyFrom);
  const newConversation = async () => {
    if (!conv) return;
    await startNewConversation(store, conv.id);
    notify('Conversație nouă. Milo nu mai continuă discuția de până acum.');
  };

  if (!code) return <Connect onConnected={(c) => setCode(c)} />;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[styles.header, { paddingTop: insets.top + space.md }]}>
        <MiloAvatar size={44} mood={sending ? 'thinking' : 'relaxed'} />
        <View style={{ flex: 1 }}>
          <T v="title" style={{ fontSize: 30, lineHeight: 34 }}>Milo.</T>
          <Pressable onPress={() => setShowUsage(!showUsage)} accessibilityRole="button" accessibilityLabel="Detalii consum">
            <T v="label" style={{ fontSize: 12 }}>Luna aceasta: {spent.toFixed(2).replace('.', ',')} din {profile.aiMonthlyBudgetUsd} USD · {showUsage ? 'ascunde' : 'detalii'}</T>
          </Pressable>
        </View>
        {canStartNew ? (
          <Pressable onPress={newConversation} accessibilityRole="button" accessibilityLabel="Conversație nouă" style={{ alignItems: 'center', minWidth: 52, minHeight: 44, justifyContent: 'center' }}>
            <MessageSquarePlus size={22} color={colors.ink} strokeWidth={1.4} />
            <T v="label" style={{ fontSize: 11 }}>Nouă</T>
          </Pressable>
        ) : null}
        <Pressable onPress={() => router.push('/memory')} accessibilityRole="button" accessibilityLabel="Ce știe Milo despre mine" style={{ alignItems: 'center', minWidth: 52, minHeight: 44, justifyContent: 'center' }}>
          <Brain size={22} color={colors.ink} strokeWidth={1.4} />
          <T v="label" style={{ fontSize: 11 }}>Ce știu</T>
        </Pressable>
      </View>

      <ScrollView ref={scroll} contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
        {messages.length === 0 ? (
          <View style={{ alignItems: 'center', paddingVertical: space.xxl }}>
            <MiloAvatar size={96} mood="happy" />
            <T v="heading" style={{ marginTop: space.lg, textAlign: 'center' }}>Neața! Cu ce te ajut?</T>
            <T v="label" style={{ textAlign: 'center', marginTop: space.sm, maxWidth: 320 }}>
              Spune-mi firesc ce ai de făcut. Adaug, caut intervale libere, mut și bifez — iar pentru schimbările importante îți cer confirmarea.
            </T>
          </View>
        ) : null}

        {showUsage ? <UsagePanel messages={messages} tz={profile.timezone} /> : null}
        {messages.map((m, i) => {
          const sep = separator(i);
          const sepView = sep ? <T key={`sep-${m.id}`} v="label" style={styles.sep}>{sep}</T> : null;
          return [sepView, m.role === 'user' ? (
          <View key={m.id} style={styles.userRow}>
            <View style={styles.userBubble}><T v="body">{m.text}</T></View>
          </View>
        ) : (
          <View key={m.id} style={styles.miloRow}>
            <MiloAvatar size={26} mood={m.error ? 'worried' : 'relaxed'} animated={false} simplified />
            <View style={{ flex: 1, gap: space.sm }}>
              <View style={[styles.miloBubble, m.error ? { backgroundColor: '#F3E6E2' } : null]}>
                <T v="body">{m.error ? (m.error.startsWith("Am apucat") ? m.error : `Nu am putut răspunde: ${m.error}`) : m.text.replace(/\*\*(.+?)\*\*/g, '$1')}</T>
              </View>
              {m.proposals?.length ? (() => {
                const ps = m.proposals!;
                const pending = ps.filter((p) => p.status === 'pending');
                const many = ps.length > 1;
                const done = ps.filter((p) => p.status === 'confirmed').length;
                return (
                  <View style={styles.proposal}>
                    <T v="meta" style={{ marginBottom: 6 }}>{pending.length ? (many ? `Propunere · ${ps.length} modificări` : 'Propunere') : done ? 'Făcut' : 'Propunere închisă'}</T>
                    {ps.map((p) => (
                      <View key={p.id} style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start', marginTop: 2 }}>
                        <T v="label" style={{ color: p.status === 'rejected' ? colors.muted : colors.ink, flex: 1, textDecorationLine: p.status === 'rejected' ? 'line-through' : 'none' }}>{many ? '• ' : ''}{p.summary}</T>
                        {many && p.status === 'pending' ? (
                          <Pressable onPress={() => decide(m, p, false)} accessibilityRole="button" accessibilityLabel={`Scoate: ${p.summary}`} hitSlop={8} style={{ padding: 2 }}>
                            <X size={14} color={colors.muted} strokeWidth={2} />
                          </Pressable>
                        ) : null}
                        {p.status === 'failed' ? <T v="label" style={{ fontSize: 12, color: colors.warning }}>nu s-a putut</T> : null}
                        {p.status === 'confirmed' && many ? <Check size={14} color={colors.primary} strokeWidth={2} /> : null}
                      </View>
                    ))}
                    {pending.length ? (
                      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm }}>
                        <Pressable onPress={() => decideAll(m, true)} accessibilityRole="button" style={[styles.pBtn, { backgroundColor: colors.primary }]}>
                          <Check size={16} color={colors.onPrimary} strokeWidth={2} />
                          <T style={[styles.pLabel, { color: colors.onPrimary }]}>{pending.length > 1 ? `Confirmă tot (${pending.length})` : 'Confirmă'}</T>
                        </Pressable>
                        <Pressable onPress={() => decideAll(m, false)} accessibilityRole="button" style={styles.pBtn}>
                          <X size={16} color={colors.ink} strokeWidth={2} />
                          <T style={styles.pLabel}>Nu</T>
                        </Pressable>
                      </View>
                    ) : (
                      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6, gap: space.md }}>
                        <T v="meta" style={{ color: done ? colors.primary : colors.muted }}>{done ? (many ? `Confirmat · ${done} făcute` : 'Confirmat · făcut') : ps.some((p) => p.status === 'failed') ? `Nu s-a putut: ${ps.find((p) => p.status === 'failed')?.error ?? ''}` : 'Refuzat · nimic schimbat'}</T>
                        {done ? <Pressable onPress={() => undoProposals(m)} accessibilityRole="button" hitSlop={8}><T v="label" style={{ fontSize: 12, color: colors.primary, fontFamily: fonts.sansSemi }}>Anulează</T></Pressable> : null}
                      </View>
                    )}
                  </View>
                );
              })() : null}
              {m.actionIds.length ? (
                <Pressable onPress={() => undoMessage(m)} accessibilityRole="button" style={{ alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' }}>
                  <T v="label" style={{ fontSize: 12 }}>{m.actionIds.length} {m.actionIds.length === 1 ? 'modificare' : 'modificări'} · <T v="label" style={{ fontSize: 12, color: colors.primary, fontFamily: fonts.sansSemi }}>Anulează</T></T>
                </Pressable>
              ) : null}
            </View>
          </View>
        )];
        })}

        {sending ? (
          <View style={styles.miloRow}>
            <MiloAvatar size={26} mood="thinking" simplified />
            <T v="label" style={{ fontStyle: 'italic', marginTop: 4 }}>Milo se gândește…</T>
          </View>
        ) : null}
      </ScrollView>

      {banner ? <View style={styles.banner}><T v="label" style={{ color: colors.ink }}>{banner}</T></View> : null}

      {messages.length === 0 && !sending ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.suggestions} keyboardShouldPersistTaps="handled">
          {SUGGESTIONS.map((s) => (
            <Pressable key={s} onPress={() => send(s)} accessibilityRole="button" style={styles.sugg}>
              <T v="label" style={{ color: colors.ink, fontSize: 13 }}>{s}</T>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      <View style={styles.inputBar}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Scrie-i lui Milo…"
          placeholderTextColor={colors.faint}
          style={styles.input}
          multiline
          numberOfLines={1}
          maxLength={2000}
          editable={!sending}
          onKeyPress={(e) => {
            const ne = e.nativeEvent as { key: string; shiftKey?: boolean };
            if (Platform.OS === 'web' && ne.key === 'Enter' && !ne.shiftKey) {
              (e as unknown as { preventDefault?: () => void }).preventDefault?.();
              send();
            }
          }}
          accessibilityLabel="Mesaj pentru Milo"
        />
        <Pressable onPress={() => send()} disabled={!text.trim() || sending} accessibilityRole="button" accessibilityLabel="Trimite" style={[styles.sendBtn, (!text.trim() || sending) && { opacity: 0.4 }]}>
          <ArrowUp size={20} color={colors.onPrimary} strokeWidth={2} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

function Connect({ onConnected }: { onConnected: (code: string) => void }) {
  const insets = useSafeAreaInsets();
  const [value, setValue] = useState('');
  const [state, setState] = useState<'idle' | 'checking' | string>('idle');
  const go = async () => {
    setState('checking');
    const r = await verifyAccessCode(value);
    if (r === 'ok') {
      setAccessCode(value.trim());
      onConnected(value.trim());
    } else {
      setState(
        r === 'wrong' ? 'Codul nu se potrivește cu ORA_ACCESS_CODE din Vercel.'
          : r === 'not_configured' ? 'Serverul nu are încă cheia AI sau codul. Verifică variabilele din Vercel și redeploy.'
            : 'Nu am putut contacta serverul. Ești online?',
      );
    }
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface, paddingTop: insets.top + space.xl, paddingHorizontal: space.xl, alignItems: 'center' }}>
      <View style={{ width: '100%', maxWidth: maxContentWidth }}>
        <T v="display">Milo.</T>
        <View style={{ alignItems: 'center', marginVertical: space.xl }}>
          <MiloAvatar size={110} mood="listening" />
        </View>
        <T v="heading" style={{ textAlign: 'center' }}>Hai să ne conectăm.</T>
        <T v="label" style={{ textAlign: 'center', marginTop: space.sm, marginBottom: space.xl }}>
          Introdu codul de acces ales de tine în Vercel (ORA_ACCESS_CODE). Îl cer o singură dată pe acest dispozitiv.
        </T>
        <TextInput
          value={value}
          onChangeText={setValue}
          placeholder="Codul de acces"
          placeholderTextColor={colors.faint}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          onSubmitEditing={go}
          style={styles.codeInput}
          accessibilityLabel="Codul de acces pentru Milo"
        />
        <View style={{ marginTop: space.md }}>
          <Button label={state === 'checking' ? 'Verific…' : 'Conectează'} disabled={!value.trim() || state === 'checking'} onPress={go} />
        </View>
        {state !== 'idle' && state !== 'checking' ? <T v="label" style={{ color: colors.warning, marginTop: space.md, textAlign: 'center' }}>{state}</T> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.xl, paddingBottom: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider, width: '100%', maxWidth: maxContentWidth + 48, alignSelf: 'center' },
  sep: { alignSelf: 'center', fontSize: 12, color: colors.faint, marginTop: space.sm },
  list: { padding: space.lg, gap: space.lg, width: '100%', maxWidth: maxContentWidth + 32, alignSelf: 'center' },
  userRow: { alignItems: 'flex-end' },
  userBubble: { backgroundColor: '#EFEBDF', borderRadius: radius.md, borderBottomRightRadius: 4, paddingHorizontal: space.md, paddingVertical: 10, maxWidth: '85%' },
  miloRow: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  miloBubble: { backgroundColor: colors.surfaceMilo, borderRadius: radius.md, borderTopLeftRadius: 4, paddingHorizontal: space.md, paddingVertical: 10 },
  proposal: { borderWidth: hairline, borderColor: colors.divider, borderRadius: radius.md, padding: space.md, backgroundColor: colors.surfaceRaised },
  pBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: hairline, borderColor: colors.divider },
  pLabel: { fontFamily: fonts.sansSemi, fontSize: 14, color: colors.ink },
  banner: { marginHorizontal: space.lg, marginBottom: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: '#F3E6E2' },
  suggestions: { paddingHorizontal: space.lg, gap: space.sm, paddingBottom: space.sm },
  sugg: { height: 38, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: hairline, borderColor: colors.divider, justifyContent: 'center' },
  inputBar: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm, borderTopWidth: hairline, borderTopColor: colors.divider, width: '100%', maxWidth: maxContentWidth + 48, alignSelf: 'center' },
  input: { flex: 1, fontFamily: fonts.sans, fontSize: 16, color: colors.ink, minHeight: 44, maxHeight: 120, borderWidth: hairline, borderColor: colors.divider, borderRadius: 22, paddingHorizontal: space.lg, paddingTop: 11, paddingBottom: 11, backgroundColor: colors.surfaceRaised },
  sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  codeInput: { fontFamily: fonts.sans, fontSize: 16, color: colors.ink, borderWidth: hairline, borderColor: colors.divider, borderRadius: radius.sm, paddingHorizontal: space.md, paddingVertical: 12, backgroundColor: colors.surfaceRaised },
});

/** Consumul real, pe răspuns: modelul, tokenii (din care din cache) și costul calculat din `usage`. */
function UsagePanel({ messages, tz }: { messages: Message[]; tz: string }) {
  const rows = messages.filter((m) => m.role === 'milo' && m.usage?.length).slice(-12).reverse();
  if (!rows.length) return <T v="label" style={{ fontSize: 12, marginBottom: space.md }}>Încă nu există răspunsuri măsurate.</T>;
  return (
    <View style={{ marginBottom: space.md, gap: 4 }}>
      {rows.map((m) => {
        const u = m.usage!;
        const input = u.reduce((s, x) => s + x.input + x.cacheRead + x.cacheWrite, 0);
        const cached = u.reduce((s, x) => s + x.cacheRead, 0);
        const out = u.reduce((s, x) => s + x.output, 0);
        const cost = u.reduce((s, x) => s + usageCost(x), 0);
        const models = [...new Set(u.map((x) => x.model))].join(' → ');
        return (
          <T key={m.id} v="label" style={{ fontSize: 11 }}>
            {toLocalTime(new Date(m.createdAt), tz)} · {models} · {u.length} {u.length === 1 ? 'apel' : 'apeluri'} · {input} in ({cached} din cache) · {out} out · {cost.toFixed(4).replace('.', ',')} USD
          </T>
        );
      })}
    </View>
  );
}
