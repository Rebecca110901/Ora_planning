import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { CollectionName, Collections } from '@/domain/types';
import { createAdapter } from './adapter';
import { ensureDefaults } from './defaults';
import { Store } from './store';

const StoreContext = createContext<Store | null>(null);

type Status = { state: 'loading' } | { state: 'ready' } | { state: 'error'; message: string };

export function StoreProvider({ children, fallback, errorView }: {
  children: ReactNode;
  fallback: ReactNode;
  errorView: (message: string, retry: () => void) => ReactNode;
}) {
  const store = useMemo(() => new Store(createAdapter()), []);
  const [status, setStatus] = useState<Status>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await store.init();
        await ensureDefaults(store);
        if (!cancelled) setStatus({ state: 'ready' });
      } catch (e) {
        if (!cancelled) setStatus({ state: 'error', message: (e as Error).message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [store, attempt]);

  if (status.state === 'loading') return <>{fallback}</>;
  if (status.state === 'error') return <>{errorView(status.message, () => { setStatus({ state: 'loading' }); setAttempt((a) => a + 1); })}</>;
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore în afara StoreProvider');
  return s;
}

/** Abonare reactivă la o colecție: componentele se actualizează la orice commit relevant. */
export function useCollection<K extends CollectionName>(name: K): Collections[K][] {
  const store = useStore();
  const [cache] = useState(() => ({ version: 0, value: store.all(name) }));
  return useSyncExternalStore(
    (cb) =>
      store.subscribe((changed) => {
        if (changed.has(name) || changed.size === 0) {
          cache.value = store.all(name);
          cache.version++;
          cb();
        }
      }),
    () => cache.value,
    () => cache.value,
  );
}

/**
 * Valoare derivată din store, recalculată la fiecare commit.
 * (Nu apela metodele store-ului direct în render: React Compiler le-ar memoiza.)
 */
export function useStoreSelect<T>(select: (s: Store) => T): T {
  const store = useStore();
  const [cache] = useState(() => ({ value: select(store) }));
  return useSyncExternalStore(
    (cb) =>
      store.subscribe(() => {
        cache.value = select(store);
        cb();
      }),
    () => cache.value,
    () => cache.value,
  );
}

export function useProfile() {
  return useCollection('profile')[0];
}
