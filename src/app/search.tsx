/**
 * Căutare globală: notițe, planner, proiecte, obiceiuri, conversații, memorie.
 * Fiecare rezultat arată sursa și deschide înregistrarea. Datele sensibile nu apar.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useProfile, useStore } from '@/data/StoreProvider';
import { SEARCH_ACCESS } from '@/domain/modules';
import { searchAll, SOURCE_LABEL, type SearchResult } from '@/domain/search';
import { EditorialHeader, EmptyState, Screen, T } from '@/ui/components';
import { longDate } from '@/ui/format';
import { BackButton, Input, kitStyles } from '@/ui/kit';
import { colors, space } from '@/ui/theme';

export default function SearchScreen() {
  const store = useStore();
  const profile = useProfile();
  const [q, setQ] = useState('');
  const results = q.trim().length >= 2 ? searchAll(store, q, { tz: profile.timezone, access: SEARCH_ACCESS }) : [];
  const groups = new Map<string, SearchResult[]>();
  for (const r of results) groups.set(r.source, [...(groups.get(r.source) ?? []), r]);

  return (
    <Screen bottomInset={48}>
      <BackButton fallback="/" />
      <EditorialHeader title="Search." compact />
      <Input value={q} onChangeText={setQ} placeholder="Caută în notițe, planner, proiecte, conversații…" autoFocus returnKeyType="search" accessibilityLabel="Caută" />
      <T v="label" style={{ fontSize: 12, marginTop: 6 }}>Fără diacritice merge la fel. Datele despre ciclu și amintirile sensibile nu apar niciodată aici.</T>
      {q.trim().length >= 2 && !results.length ? <EmptyState title="Nimic găsit." body="Încearcă alte cuvinte. Caut doar în ce există în aplicație." /> : null}
      {[...groups].map(([src, list]) => (
        <View key={src} style={{ marginTop: space.xl }}>
          <T v="meta" style={{ marginBottom: space.xs }}>{SOURCE_LABEL[src as SearchResult['source']]} · {list.length}</T>
          {list.slice(0, 10).map((r) => (
            <Pressable key={r.source + r.id} onPress={() => router.push(r.href as never)} style={kitStyles.row} accessibilityRole="link" accessibilityLabel={`${SOURCE_LABEL[r.source]}: ${r.title}. ${r.snippet}`}>
              <View style={{ flex: 1 }}>
                {r.title ? <T v="body" numberOfLines={1}>{r.title}</T> : null}
                {r.snippet ? <T v="label" numberOfLines={2} style={{ fontSize: 13, color: r.title ? colors.muted : colors.ink }}>{r.snippet}</T> : null}
                {r.date ? <T v="label" style={{ fontSize: 12 }}>{longDate(r.date)}</T> : null}
              </View>
            </Pressable>
          ))}
        </View>
      ))}
    </Screen>
  );
}
