import { useCollection } from '@/data/StoreProvider';
import { EditorialHeader, EmptyState, Screen, StatusNote } from '@/ui/components';

/** Insights — fără statistici fictive: până există date și etapa 5, arătăm doar starea reală. */
export default function InsightsScreen() {
  const done = useCollection('tasks').filter((t) => t.status === 'done' && !t.isDemo).length;
  return (
    <Screen>
      <EditorialHeader title="My insights." />
      <EmptyState
        title="Analizele apar când există date."
        body={done ? `Ai ${done} activități finalizate. Rapoartele complete vin în etapa 5.` : 'Nu afișez statistici inventate. Pe măsură ce folosești aplicația, aici apar timpul, obiceiurile, banii și obiectivele.'}
      />
      <StatusNote>Indicatorii, donut-ul „Where my time goes”, Weekly Review și Monthly Reset sunt planificate în etapa 5.</StatusNote>
    </Screen>
  );
}
