import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import Storage from 'expo-sqlite/kv-store';
import { AutologStore, type ChangeSet, type OdometerUnit, type Snapshot, type StorageAdapter } from '@open-autolog/shared';
import { setFileServer, syncFiles } from './files';
import { rescheduleNotices } from './notify';

/** Snapshot kept in on-device SQLite. */
class SqliteKvStorage implements StorageAdapter {
  constructor(private key: string) {}
  async load() {
    const raw = await Storage.getItemAsync(this.key);
    return raw ? (JSON.parse(raw) as Snapshot) : null;
  }
  async save(s: Snapshot) {
    await Storage.setItemAsync(this.key, JSON.stringify(s));
  }
  async clear() {
    await Storage.removeItemAsync(this.key);
  }
}

/** Where the data lives. `server: null` means this phone only, no account. */
export interface Account {
  server: { baseUrl: string; token: string; username: string } | null;
}

const ACCOUNT_KEY = 'oa.account';

/** Never throws: if the keychain can't be read the app shows the welcome screen instead of hanging. */
export async function loadAccount(): Promise<Account | null> {
  try {
    const raw = await SecureStore.getItemAsync(ACCOUNT_KEY);
    return raw ? (JSON.parse(raw) as Account) : null;
  } catch (e) {
    console.warn('Could not read the saved account', e);
    return null;
  }
}

export async function saveAccount(a: Account | null) {
  try {
    if (a) await SecureStore.setItemAsync(ACCOUNT_KEY, JSON.stringify(a));
    else await SecureStore.deleteItemAsync(ACCOUNT_KEY);
  } catch (e) {
    console.warn('Could not save the account', e);
  }
}

export let store: AutologStore;
let cleanup: (() => void) | null = null;

/**
 * Opens the store for an account. `carry` is data from the store that was open before
 * (moving from phone-only to a server, or back), merged in so nothing is left behind.
 */
export async function initStore(account: Account, carry?: ChangeSet) {
  cleanup?.();
  const key = account.server ? `snapshot:${account.server.username}@${account.server.baseUrl}` : 'snapshot:local';
  store = new AutologStore(new SqliteKvStorage(key));
  await store.init();
  if (carry) store.restoreBackup({ changes: carry, skipped: 0 });

  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  const planSoon = () => {
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => void rescheduleNotices(store), 1500);
  };
  planSoon();

  let syncTimer: ReturnType<typeof setTimeout> | undefined;
  let interval: ReturnType<typeof setInterval> | undefined;
  // Files follow the rows: once the server knows about an attachment, its file is sent up.
  const trySync = () =>
    void store
      .sync()
      .catch(() => {})
      .then(() => syncFiles(store));
  setFileServer(account.server);
  if (!account.server) void syncFiles(store);
  if (account.server) {
    store.server = { baseUrl: account.server.baseUrl, token: account.server.token };
    trySync();
    interval = setInterval(trySync, 60_000);
  }
  let lastPending = store.pendingCount();
  let lastVersion = store.version;
  const unsub = store.subscribe(() => {
    if (store.version !== lastVersion) planSoon();
    lastVersion = store.version;
    const p = store.pendingCount();
    if (account.server && p > 0 && p !== lastPending) {
      clearTimeout(syncTimer);
      syncTimer = setTimeout(trySync, 2000);
    }
    lastPending = p;
  });
  const appState = AppState.addEventListener('change', (s) => {
    if (s === 'active' && account.server) trySync();
    if (s === 'background') void store.persist();
  });
  cleanup = () => {
    unsub();
    clearInterval(interval);
    clearTimeout(syncTimer);
    clearTimeout(noticeTimer);
    appState.remove();
  };
  return store;
}

export function useStore(): AutologStore {
  useSyncExternalStore(
    (cb) => store.subscribe(cb),
    () => store.version,
  );
  return store;
}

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

export function normalizeServerUrl(input: string): string {
  let u = input.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(u)) {
    // No scheme typed: home-network addresses are almost always plain HTTP, public names HTTPS.
    const host = u.split(/[/:]/)[0]!.toLowerCase();
    const local = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host === 'localhost' || /\.(local|lan|home|internal|home\.arpa)$/.test(host) || !host.includes('.');
    u = `${local ? 'http' : 'https'}://${u}`;
  }
  return u;
}
