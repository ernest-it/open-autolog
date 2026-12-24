import { useSyncExternalStore } from 'react';
import { AutologStore, type OdometerUnit, type Snapshot, type StorageAdapter } from '@open-autolog/shared';

/** IndexedDB-backed snapshot storage (one record per account). */
class IdbStorage implements StorageAdapter {
  constructor(private key: string) {}
  private open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('open-autolog', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  private async tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const r = fn(db.transaction('kv', mode).objectStore('kv'));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  async load() {
    try {
      return ((await this.tx('readonly', (s) => s.get(this.key))) as Snapshot | undefined) ?? null;
    } catch {
      return null;
    }
  }
  async save(snap: Snapshot) {
    await this.tx('readwrite', (s) => s.put(snap, this.key));
  }
  async clear() {
    await this.tx('readwrite', (s) => s.delete(this.key));
  }
}

const AUTH_KEY = 'oa.auth';
export interface Auth {
  token: string;
  username: string;
  baseUrl: string;
}

export function loadAuth(): Auth | null {
  try {
    return JSON.parse(localStorage.getItem(AUTH_KEY) ?? 'null') as Auth | null;
  } catch {
    return null;
  }
}

export function saveAuth(a: Auth | null) {
  if (a) localStorage.setItem(AUTH_KEY, JSON.stringify(a));
  else localStorage.removeItem(AUTH_KEY);
}

export let store: AutologStore;
const syncNow = () => void store?.sync().catch(() => {});
let wired = false;

export async function initStore(auth: Auth) {
  const s = new AutologStore(new IdbStorage('snapshot:' + auth.username));
  await s.init();
  s.server = { baseUrl: auth.baseUrl, token: auth.token };
  store = s;
  syncNow();
  // Send edits shortly after they are made.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastPending = s.pendingCount();
  s.subscribe(() => {
    const p = s.pendingCount();
    if (p > 0 && p !== lastPending) {
      clearTimeout(timer);
      timer = setTimeout(() => void s.sync().catch(() => {}), 1500);
    }
    lastPending = p;
  });
  if (!wired) {
    wired = true;
    setInterval(syncNow, 60_000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') syncNow();
    });
    window.addEventListener('online', syncNow);
  }
  return s;
}

/** Re-render whenever the store changes. */
export function useStore(): AutologStore {
  useSyncExternalStore(
    (cb) => store.subscribe(cb),
    () => store.version,
  );
  return store;
}

/** Same settings row the phone app uses, so the defaults follow the account. */
export interface Prefs {
  currency: string;
  odometerUnit: OdometerUnit;
  notifications: boolean;
}

export const DEFAULT_PREFS: Prefs = { currency: 'USD', odometerUnit: 'mi', notifications: true };

export function usePrefs(): Prefs {
  const s = useStore();
  return { ...DEFAULT_PREFS, ...s.setting<Partial<Prefs>>('prefs', {}) };
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const auth = loadAuth();
  const res = await fetch((auth?.baseUrl ?? '') + path, {
    ...init,
    headers: {
      ...(typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}),
      ...(auth ? { authorization: 'Bearer ' + auth.token } : {}),
      ...(init.headers as Record<string, string>),
    },
  });
  const ct = res.headers.get('content-type') ?? '';
  const body = ct.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new Error((body as { error?: string })?.error ?? 'HTTP ' + res.status);
  return body as T;
}
