// Offline-first client store shared by the web UI and the mobile app.
//
// * All rows are held in memory and persisted through a StorageAdapter.
// * Every local change bumps `updatedAt` and marks the row as pending.
// * `sync()` pushes pending rows and pulls everything newer than the last server
//   revision. With no server set, the store simply works on its own.

import { makeBackup, type Backup, type ParsedBackup } from './backup';
import { cropFields, type Crop } from './crop';
import {
  COLLECTION_NAMES,
  type Attachment,
  type ChangeSet,
  type CollectionName,
  type ComplianceItem,
  type Reminder,
  type RowTypes,
  type SyncResponse,
  type Vehicle,
} from './schema';
import { addMonths, badgesFor, latestOdometer, localDay, type Badge } from './status';

export interface Snapshot {
  rev: number;
  rows: { [K in CollectionName]?: RowTypes[K][] };
  pending: { [K in CollectionName]?: string[] };
}

export interface StorageAdapter {
  load(): Promise<Snapshot | null>;
  save(snapshot: Snapshot): Promise<void>;
  clear?(): Promise<void>;
}

export class MemoryStorage implements StorageAdapter {
  data: Snapshot | null = null;
  async load() {
    return this.data ? structuredClone(this.data) : null;
  }
  async save(s: Snapshot) {
    this.data = structuredClone(s);
  }
  async clear() {
    this.data = null;
  }
}

export interface ServerConfig {
  baseUrl: string;
  token: string;
}

type Maps = { [K in CollectionName]: Map<string, RowTypes[K]> };
export type Editable<T> = Omit<T, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>;

export function randomId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Collections whose rows belong to a vehicle and go when it goes. */
const VEHICLE_CHILDREN = ['complianceItems', 'maintenanceRecords', 'odometerReadings', 'reminders', 'attachments'] as const;

export class AutologStore {
  private maps: Maps = Object.fromEntries(COLLECTION_NAMES.map((c) => [c, new Map()])) as unknown as Maps;
  private pending = Object.fromEntries(COLLECTION_NAMES.map((c) => [c, new Set<string>()])) as unknown as {
    [K in CollectionName]: Set<string>;
  };
  private listeners = new Set<() => void>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private syncing: Promise<SyncResponse | null> | null = null;
  rev = 0;
  version = 0;
  server: ServerConfig | null = null;
  lastSyncError: string | null = null;
  lastSyncAt: number | null = null;

  constructor(
    private storage: StorageAdapter,
    private opts: { now?: () => number; fetch?: typeof fetch } = {},
  ) {}

  private now() {
    return this.opts.now?.() ?? Date.now();
  }

  today(): string {
    return localDay(new Date(this.now()));
  }

  async init() {
    const snap = await this.storage.load();
    if (snap) {
      this.rev = snap.rev;
      for (const c of COLLECTION_NAMES) {
        for (const r of snap.rows[c] ?? []) (this.maps[c] as Map<string, unknown>).set(r.id, r);
        for (const id of snap.pending[c] ?? []) this.pending[c].add(id);
      }
    }
    this.emit(false);
  }

  // ---- subscription ---------------------------------------------------------
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(persist = true) {
    this.version++;
    for (const l of this.listeners) l();
    if (persist) this.schedulePersist();
  }

  private schedulePersist() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.persist(), 200);
  }

  async persist() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const snap: Snapshot = { rev: this.rev, rows: {}, pending: {} };
    for (const c of COLLECTION_NAMES) {
      (snap.rows as Record<string, unknown[]>)[c] = [...this.maps[c].values()];
      snap.pending[c] = [...this.pending[c]];
    }
    await this.storage.save(snap);
  }

  /** Forgets everything on this device. Used when signing out of a server. */
  async reset() {
    for (const c of COLLECTION_NAMES) {
      this.maps[c].clear();
      this.pending[c].clear();
    }
    this.rev = 0;
    await this.storage.clear?.();
    this.emit();
  }

  /**
   * Call when the device is pointed at a (different) server: everything already
   * here is marked to be sent, and the pull starts from the beginning.
   */
  attachServer(server: ServerConfig | null) {
    this.server = server;
    if (!server) return;
    this.rev = 0;
    for (const c of COLLECTION_NAMES) for (const id of this.maps[c].keys()) this.pending[c].add(id);
    this.emit();
  }

  // ---- generic access -------------------------------------------------------
  all<K extends CollectionName>(c: K, includeDeleted = false): RowTypes[K][] {
    const rows = [...this.maps[c].values()] as RowTypes[K][];
    return includeDeleted ? rows : rows.filter((r) => !r.deletedAt);
  }

  get<K extends CollectionName>(c: K, id: string): RowTypes[K] | undefined {
    const r = this.maps[c].get(id) as RowTypes[K] | undefined;
    return r && !r.deletedAt ? r : undefined;
  }

  pendingCount(): number {
    return COLLECTION_NAMES.reduce((a, c) => a + this.pending[c].size, 0);
  }

  insert<K extends CollectionName>(c: K, data: Editable<RowTypes[K]> & { id?: string }): RowTypes[K] {
    const t = this.now();
    const row = { ...data, id: data.id ?? randomId(), createdAt: t, updatedAt: t, deletedAt: null } as RowTypes[K];
    this.put(c, row);
    return row;
  }

  update<K extends CollectionName>(c: K, id: string, patch: Partial<Editable<RowTypes[K]>>): RowTypes[K] | undefined {
    const cur = this.maps[c].get(id) as RowTypes[K] | undefined;
    if (!cur || cur.deletedAt) return undefined;
    const row = { ...cur, ...patch, updatedAt: Math.max(this.now(), cur.updatedAt + 1) } as RowTypes[K];
    this.put(c, row);
    return row;
  }

  remove(c: CollectionName, id: string) {
    const cur = this.maps[c].get(id);
    if (!cur || cur.deletedAt) return;
    const t = Math.max(this.now(), cur.updatedAt + 1);
    this.put(c, { ...cur, deletedAt: t, updatedAt: t } as never);
  }

  private put<K extends CollectionName>(c: K, row: RowTypes[K]) {
    (this.maps[c] as Map<string, RowTypes[K]>).set(row.id, row);
    this.pending[c].add(row.id);
    this.emit();
  }

  /** Applies rows from the server or a backup. A newer local edit is kept. */
  applyRemote(changes: ChangeSet, markPending = false): number {
    let applied = 0;
    for (const c of COLLECTION_NAMES) {
      for (const r of (changes[c] ?? []) as RowTypes[typeof c][]) {
        const cur = this.maps[c].get(r.id);
        if (cur && cur.updatedAt > r.updatedAt && (markPending || this.pending[c].has(r.id))) continue;
        (this.maps[c] as Map<string, unknown>).set(r.id, r);
        if (markPending) this.pending[c].add(r.id);
        applied++;
      }
    }
    this.emit();
    return applied;
  }

  // ---- backup -----------------------------------------------------------------
  backup(): Backup {
    const data: ChangeSet = {};
    for (const c of COLLECTION_NAMES) (data as Record<string, unknown[]>)[c] = this.all(c);
    return makeBackup(data, this.now());
  }

  /** Merges a backup into the store; rows newer on this device are kept. Returns rows taken. */
  restoreBackup(backup: ParsedBackup): number {
    return this.applyRemote(backup.changes, true);
  }

  // ---- sync -------------------------------------------------------------------
  sync(): Promise<SyncResponse | null> {
    if (!this.server) return Promise.resolve(null);
    if (!this.syncing) {
      this.syncing = this.doSync().finally(() => {
        this.syncing = null;
      });
    }
    return this.syncing;
  }

  private async doSync(): Promise<SyncResponse | null> {
    const server = this.server!;
    const pushed: { c: CollectionName; id: string; updatedAt: number }[] = [];
    const changes: ChangeSet = {};
    for (const c of COLLECTION_NAMES) {
      const rows: unknown[] = [];
      for (const id of this.pending[c]) {
        const r = this.maps[c].get(id);
        if (!r) continue;
        rows.push(r);
        pushed.push({ c, id, updatedAt: r.updatedAt });
      }
      if (rows.length) (changes as Record<string, unknown[]>)[c] = rows;
    }
    const f = this.opts.fetch ?? fetch;
    const url = `${server.baseUrl.replace(/\/$/, '')}/api/v1/sync`;
    try {
      let body: SyncResponse;
      let first = true;
      do {
        const res = await f(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${server.token}` },
          body: JSON.stringify({ since: this.rev, changes: first ? changes : {} }),
        });
        if (!res.ok) throw new Error(res.status === 401 ? 'Not signed in (HTTP 401)' : `Sync failed: HTTP ${res.status}`);
        body = (await res.json()) as SyncResponse;
        if (first) {
          // Rows edited again while the request was in flight stay pending.
          for (const p of pushed) {
            const cur = this.maps[p.c].get(p.id);
            if (cur && cur.updatedAt === p.updatedAt) this.pending[p.c].delete(p.id);
          }
          first = false;
        }
        this.applyRemote(body.changes);
        this.rev = body.rev;
      } while (body.more);
      this.lastSyncError = null;
      this.lastSyncAt = this.now();
      this.emit();
      await this.persist();
      return body;
    } catch (e) {
      this.lastSyncError = e instanceof Error ? e.message : String(e);
      this.emit(false);
      throw e;
    }
  }

  // ---- vehicles -----------------------------------------------------------------
  vehicles(includeArchived = false): Vehicle[] {
    return this.all('vehicles')
      .filter((v) => includeArchived || !v.archived)
      .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt);
  }

  addVehicle(data: Partial<Editable<Vehicle>> & { name: string }): Vehicle {
    const position = this.all('vehicles').reduce((max, v) => Math.max(max, v.position + 1), 0);
    return this.insert('vehicles', {
      year: null,
      make: null,
      model: null,
      trim: null,
      color: null,
      vin: null,
      plate: null,
      plateRegion: null,
      odometerUnit: 'mi',
      notes: null,
      archived: false,
      position,
      ...data,
    });
  }

  /** Deletes a vehicle and everything recorded for it. */
  deleteVehicle(vehicleId: string) {
    for (const c of VEHICLE_CHILDREN) {
      for (const r of this.all(c)) if (r.vehicleId === vehicleId) this.remove(c, r.id);
    }
    this.remove('vehicles', vehicleId);
  }

  badges(vehicleId: string): Badge[] {
    return badgesFor(this.all('complianceItems'), vehicleId, this.today());
  }

  odometer(vehicleId: string): number | null {
    return latestOdometer(vehicleId, this.all('odometerReadings'), this.all('maintenanceRecords'));
  }

  // ---- compliance -----------------------------------------------------------------
  complianceHistory(vehicleId: string): ComplianceItem[] {
    return this.all('complianceItems')
      .filter((i) => i.vehicleId === vehicleId)
      .sort((a, b) => (a.expiresOn < b.expiresOn ? 1 : -1));
  }

  /**
   * Records a renewal: the old item is kept as history and a new one takes its place,
   * carrying over the provider and reference unless they are given again.
   */
  renewCompliance(itemId: string, next: { expiresOn: string } & Partial<Editable<ComplianceItem>>): ComplianceItem | undefined {
    const old = this.get('complianceItems', itemId);
    if (!old) return undefined;
    const item = this.insert('complianceItems', {
      vehicleId: old.vehicleId,
      kind: old.kind,
      label: old.label,
      issuedOn: this.today(),
      provider: old.provider,
      reference: old.reference,
      costCents: null,
      currency: old.currency,
      notes: null,
      ...next,
      renewedFromId: old.id,
      supersededAt: null,
    });
    this.update('complianceItems', old.id, { supersededAt: this.now() });
    return item;
  }

  // ---- reminders --------------------------------------------------------------------
  /** Marks a reminder done and, when it repeats, schedules the next one. */
  completeReminder(reminderId: string): Reminder | undefined {
    const r = this.get('reminders', reminderId);
    if (!r || r.completedOn) return undefined;
    const today = this.today();
    this.update('reminders', r.id, { completedOn: today });
    if (r.repeatMonths == null && r.repeatDistance == null) return undefined;
    const odo = this.odometer(r.vehicleId);
    return this.insert('reminders', {
      vehicleId: r.vehicleId,
      title: r.title,
      dueOn: r.repeatMonths != null ? addMonths(today, r.repeatMonths) : null,
      dueOdometer: r.repeatDistance != null && odo != null ? odo + r.repeatDistance : null,
      repeatMonths: r.repeatMonths,
      repeatDistance: r.repeatDistance,
      completedOn: null,
      notes: r.notes,
    });
  }

  // ---- photos and documents ---------------------------------------------------------
  /** The photo shown for a vehicle: the newest one. */
  photo(vehicleId: string): Attachment | undefined {
    return this.all('attachments')
      .filter((a) => a.vehicleId === vehicleId && a.kind === 'photo')
      .sort((a, b) => b.createdAt - a.createdAt)[0];
  }

  documents(vehicleId: string): Attachment[] {
    return this.all('attachments')
      .filter((a) => a.vehicleId === vehicleId && a.kind === 'document')
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  /**
   * Documents that prove an expiry item, e.g. the insurance card: those attached to the item
   * itself first, then those attached to the items it replaced when it was renewed.
   */
  documentsFor(item: ComplianceItem): Attachment[] {
    const same = new Set(
      this.all('complianceItems')
        .filter((c) => c.vehicleId === item.vehicleId && c.kind === item.kind && (c.label ?? null) === (item.label ?? null))
        .map((c) => c.id),
    );
    const own = (a: Attachment) => (a.complianceItemId === item.id ? 0 : 1);
    return this.documents(item.vehicleId)
      .filter((a) => a.complianceItemId != null && same.has(a.complianceItemId))
      .sort((a, b) => own(a) - own(b) || b.createdAt - a.createdAt);
  }

  /** Makes `data` the vehicle's photo, replacing any earlier one. The caller stores the file under the returned id. */
  setPhoto(vehicleId: string, data: Pick<Attachment, 'fileName' | 'mimeType' | 'size' | 'width' | 'height'> & { id?: string }): Attachment {
    for (const a of this.all('attachments')) if (a.vehicleId === vehicleId && a.kind === 'photo') this.remove('attachments', a.id);
    return this.insert('attachments', { vehicleId, kind: 'photo', title: null, complianceItemId: null, ...cropFields(null), ...data });
  }

  /** Chooses the part of a photo shown on the card; null shows the whole photo again. */
  setCrop(attachmentId: string, crop: Crop | null) {
    return this.update('attachments', attachmentId, cropFields(crop));
  }

  // ---- settings ---------------------------------------------------------------------
  setting<T>(key: string, fallback: T): T {
    const row = this.get('settings', key);
    if (!row) return fallback;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return fallback;
    }
  }

  setSetting(key: string, value: unknown) {
    const json = JSON.stringify(value);
    const cur = this.maps.settings.get(key);
    if (cur && !cur.deletedAt) this.update('settings', key, { value: json });
    else if (cur) this.put('settings', { ...cur, value: json, deletedAt: null, updatedAt: Math.max(this.now(), cur.updatedAt + 1) });
    else this.insert('settings', { id: key, value: json });
  }
}
