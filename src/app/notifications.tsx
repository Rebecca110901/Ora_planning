/**
 * Centrul de notificări: primite (citit/necitit), programate, activare și setări (spec cap. 17).
 */
import { router, type Href } from 'expo-router';
import { Bell, ChevronLeft } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { disablePush, enablePush, pushStatus, type PushStatus } from '@/data/push';
import { getAccessCode } from '@/data/secret';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { computePlan } from '@/data/usePushSync';
import type { NotificationRecord, Ritual } from '@/domain/types';
import { Button, Divider, EditorialHeader, Screen, StatusNote, T } from '@/ui/components';
import { useTaskSheet } from '@/ui/TaskSheet';
import { colors, fonts, hairline, lining, radius, space } from '@/ui/theme';

const STATUS_TEXT: Record<PushStatus, string> = {
  on: 'Notificările sunt activate pe acest dispozitiv.',
  off: 'Notificările sunt oprite pe acest dispozitiv.',
  denied: 'Ai refuzat notificările pentru Ora. Le poți permite din Setări iPhone › Notificări › Ora.',
  needs_install: 'Pe iPhone, notificările merg doar din aplicația adăugată pe ecranul principal: Safari › butonul de partajare › „Adaugă pe ecranul principal”, apoi deschide Ora de acolo.',
  unsupported: 'Acest browser nu suportă notificări. Pe iPhone, folosește Ora de pe ecranul principal (iOS 16.4+).',
  not_configured: 'Serverul de notificări nu e configurat încă (Supabase). Activează din nou după configurare.',
};

const RITUAL_LABELS: Partial<Record<Ritual['kind'], string>> = {
  morning: 'Morning Briefing',
  evening: 'Evening Review',
  weekly: 'Weekly Reset (duminică)',
  midday: 'Midday Check-in (doar la conflicte)',
  monthly: 'Monthly Reset (pe 1, despre luna trecută)',
  quarterly: 'Quarterly Review (pe 1 al trimestrului)',
};

export default function NotificationsScreen() {
  const store = useStore();
  const profile = useProfile();
  const { notify } = useTaskSheet();
  const records = useCollection('notifications').sort((a, b) => b.fireAt.localeCompare(a.fireAt));
  const rituals = useCollection('rituals');
  const permissions = useCollection('permissions')[0];
  useCollection('tasks');
  const [status, setStatus] = useState<PushStatus>(() => pushStatus());
  const [busy, setBusy] = useState(false);
  const plan = computePlan(store).filter((p) => Date.parse(p.fireAt) < Date.now() + 24 * 3600000);
  const unread = records.filter((r) => r.status === 'delivered');
  const tz = profile.timezone;
  const fmt = (iso: string) => new Date(iso).toLocaleString('ro-RO', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit' });

  // marchează ca citite la ieșirea din ecran
  useEffect(() => () => {
    const ids = store.all('notifications').filter((r) => r.status === 'delivered').map((r) => r.id);
    if (ids.length) store.commit({ actor: 'user', kind: 'chat.notification.read', description: 'Notificări citite', ops: ids.map((id) => ({ type: 'patch' as const, collection: 'notifications' as const, id, changes: { status: 'read' } })) }).catch(() => undefined);
  }, [store]);

  const toggle = async () => {
    setBusy(true);
    try {
      if (status === 'on') {
        await disablePush();
        setStatus(pushStatus());
      } else {
        if (!getAccessCode()) {
          notify('Conectează-l întâi pe Milo (codul de acces), apoi activează notificările.');
          return;
        }
        const s = await enablePush();
        setStatus(s);
        if (s === 'on') notify('Gata! Vei primi notificări și cu aplicația închisă.');
      }
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const setRitual = (r: Ritual, enabled: boolean) =>
    store.commit({ actor: 'user', kind: 'settings.ritual', description: `${RITUAL_LABELS[r.kind]}: ${enabled ? 'pornit' : 'oprit'}`, ops: [{ type: 'patch', collection: 'rituals', id: r.id, changes: { enabled } }] });
  const setProactive = (on: boolean) =>
    permissions && store.commit({ actor: 'user', kind: 'settings.proactive', description: `Inițiativa lui Milo: ${on ? 'pornită' : 'oprită'}`, ops: [{ type: 'patch', collection: 'permissions', id: permissions.id, changes: { proactive: { ...permissions.proactive, wellbeing: on, projects: on } } }] });
  const proactiveOn = permissions ? permissions.proactive.wellbeing !== false || permissions.proactive.projects !== false : true;

  const open = (r: NotificationRecord) => router.push((r.url || '/') as Href);

  return (
    <Screen bottomInset={48}>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} accessibilityRole="button" accessibilityLabel="Înapoi" style={styles.back}>
        <ChevronLeft size={26} color={colors.ink} strokeWidth={1.4} />
      </Pressable>
      <EditorialHeader title="Notificări." />

      <View style={styles.statusBox}>
        <Bell size={20} color={status === 'on' ? colors.primary : colors.muted} strokeWidth={1.5} />
        <View style={{ flex: 1 }}>
          <T v="body">{STATUS_TEXT[status]}</T>
          {status === 'on' || status === 'off' || status === 'not_configured' ? (
            <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}>
              <Button label={busy ? 'Un moment…' : status === 'on' ? 'Oprește notificările' : 'Activează notificările'} variant={status === 'on' ? 'ghost' : 'primary'} disabled={busy} onPress={toggle} />
            </View>
          ) : null}
        </View>
      </View>

      <T v="meta" style={styles.section}>Primite{unread.length ? ` · ${unread.length} noi` : ''}</T>
      {records.length === 0 ? <T v="label">Nimic încă.</T> : null}
      {records.slice(0, 40).map((r) => (
        <Pressable key={r.id} onPress={() => open(r)} accessibilityRole="button" style={styles.row}>
          {r.status === 'delivered' ? <View style={styles.dot} accessibilityLabel="necitit" /> : <View style={{ width: 8 }} />}
          <View style={{ flex: 1 }}>
            <T v="body" style={r.status === 'delivered' ? { fontFamily: fonts.sansSemi } : undefined}>{r.title}</T>
            <T v="label" style={{ fontSize: 13 }}>{r.body}</T>
            <T v="label" style={{ fontSize: 11, marginTop: 2 }}>{fmt(r.fireAt)} · {r.kind === 'proactive' ? 'Milo' : r.kind === 'ritual' ? 'ritual' : 'memento'}</T>
          </View>
        </Pressable>
      ))}

      <T v="meta" style={styles.section}>Programate în următoarele 24 de ore</T>
      {plan.length === 0 ? <T v="label">Nimic programat.</T> : null}
      {plan.map((p) => (
        <View key={p.key} style={styles.row}>
          <T style={styles.time}>{new Date(p.fireAt).toLocaleTimeString('ro-RO', { timeZone: tz, hour: '2-digit', minute: '2-digit' })}</T>
          <View style={{ flex: 1 }}>
            <T v="body">{p.title}</T>
            <T v="label" style={{ fontSize: 13 }}>{p.body}</T>
          </View>
        </View>
      ))}
      {status !== 'on' && plan.length ? <StatusNote>Acestea apar aici în aplicație; pe ecranul telefonului vin doar după ce activezi notificările.</StatusNote> : null}

      <T v="meta" style={styles.section}>Setări</T>
      {(['morning', 'evening', 'weekly', 'monthly', 'quarterly', 'midday'] as Ritual['kind'][]).map((k) => {
        const r = rituals.find((x) => x.kind === k);
        if (!r) return null;
        return (
          <View key={k} style={styles.setting}>
            <View style={{ flex: 1 }}>
              <T v="body">{RITUAL_LABELS[k]}</T>
              {r.time ? <T v="label" style={{ fontSize: 12 }}>la {r.time}</T> : null}
            </View>
            <Switch value={r.enabled} onValueChange={(v) => { setRitual(r, v); }} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} accessibilityLabel={RITUAL_LABELS[k]} />
          </View>
        );
      })}
      <View style={styles.setting}>
        <View style={{ flex: 1 }}>
          <T v="body">Inițiativa lui Milo</T>
          <T v="label" style={{ fontSize: 12 }}>Zile prea pline, amânări repetate, termene fără timp rezervat — maximum {permissions?.maxUnsolicitedPerDay ?? 3} pe zi.</T>
        </View>
        <Switch value={proactiveOn} onValueChange={(v) => { setProactive(v); }} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} accessibilityLabel="Inițiativa lui Milo" />
      </View>
      <Divider style={{ marginTop: space.md }} />
      <T v="label" style={{ fontSize: 12, marginTop: space.md }}>
        Ore de liniște: {permissions?.quietHours.start}–{permissions?.quietHours.end} (fără mementouri de activități). O sarcină finalizată sau mutată nu mai primește notificări vechi.
      </T>
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { width: 44, height: 44, justifyContent: 'center' },
  statusBox: { flexDirection: 'row', gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.surfaceMilo },
  section: { marginTop: space.xxl, marginBottom: space.sm },
  row: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start', paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary, marginTop: 8 },
  time: { ...lining, fontFamily: fonts.serifItalic, fontSize: 18, color: colors.ink, width: 52 },
  setting: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
});
