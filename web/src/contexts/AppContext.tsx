import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { backend } from '../lib/api';
import { loadStaticRiderCatalogWithMeta } from '../lib/api/catalog';
import type { DataSourceInfo, Rider, UserProfile } from '../types/domain';

interface RiderDrawerAction {
  readonly label: string;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}

interface AppContextValue {
  readonly user: UserProfile | null;
  readonly loadingAuth: boolean;
  readonly riders: Rider[];
  readonly ridersById: ReadonlyMap<number, Rider>;
  readonly dataSource: DataSourceInfo | null;
  readonly loadingRiders: boolean;
  readonly backendMode: 'supabase' | 'demo';
  readonly inspectedRider: Rider | null;
  readonly inspectedAction: RiderDrawerAction | null;
  readonly openRiderDrawer: (riderId: number, action?: RiderDrawerAction) => void;
  readonly closeRiderDrawer: () => void;
  readonly refreshUser: () => Promise<void>;
  readonly signOut: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [riders, setRiders] = useState<Rider[]>([]);
  const [dataSource, setDataSource] = useState<DataSourceInfo | null>(null);
  const [loadingRiders, setLoadingRiders] = useState(true);
  const [inspectedRiderId, setInspectedRiderId] = useState<number | null>(null);
  const [inspectedAction, setInspectedAction] = useState<RiderDrawerAction | null>(null);

  const refreshUser = useCallback(async () => {
    const current = await backend.getCurrentUser();
    setUser(current);
  }, []);

  useEffect(() => {
    let active = true;
    void backend
      .getCurrentUser()
      .then((u) => {
        if (active) setUser(u);
      })
      .finally(() => {
        if (active) setLoadingAuth(false);
      });

    const unsub = backend.onAuthStateChange((u) => {
      if (active) setUser(u);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([
      backend.getRidersCatalog(),
      loadStaticRiderCatalogWithMeta().catch(() => null),
    ])
      .then(([list, meta]) => {
        if (!active) return;
        setRiders(list);
        if (meta?.dataSource) setDataSource(meta.dataSource);
      })
      .finally(() => {
        if (active) setLoadingRiders(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const ridersById = useMemo(() => {
    const map = new Map<number, Rider>();
    for (const r of riders) map.set(r.id, r);
    return map;
  }, [riders]);

  const inspectedRider = useMemo(
    () => (inspectedRiderId !== null ? ridersById.get(inspectedRiderId) ?? null : null),
    [inspectedRiderId, ridersById],
  );

  const openRiderDrawer = useCallback((riderId: number, action?: RiderDrawerAction) => {
    setInspectedRiderId(riderId);
    setInspectedAction(action ?? null);
  }, []);

  const closeRiderDrawer = useCallback(() => {
    setInspectedRiderId(null);
    setInspectedAction(null);
  }, []);

  const signOut = useCallback(async () => {
    await backend.signOut();
    setUser(null);
  }, []);

  const value: AppContextValue = useMemo(
    () => ({
      user,
      loadingAuth,
      riders,
      ridersById,
      dataSource,
      loadingRiders,
      backendMode: backend.mode,
      inspectedRider,
      inspectedAction,
      openRiderDrawer,
      closeRiderDrawer,
      refreshUser,
      signOut,
    }),
    [
      user,
      loadingAuth,
      riders,
      ridersById,
      dataSource,
      loadingRiders,
      inspectedRider,
      inspectedAction,
      openRiderDrawer,
      closeRiderDrawer,
      refreshUser,
      signOut,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
