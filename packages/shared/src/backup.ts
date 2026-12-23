import { COLLECTIONS, COLLECTION_NAMES, type ChangeSet } from './schema';

export const BACKUP_FORMAT = 'open-autolog-backup';

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: 1;
  exportedAt: number;
  data: ChangeSet;
}

export function makeBackup(data: ChangeSet, now: number): Backup {
  return { format: BACKUP_FORMAT, version: 1, exportedAt: now, data };
}

export interface ParsedBackup {
  changes: ChangeSet;
  /** Rows that did not pass validation and were left out. */
  skipped: number;
}

/** Reads a backup file, keeping only rows that pass the schema. Throws when it is not a backup at all. */
export function parseBackup(input: unknown): ParsedBackup {
  const obj = typeof input === 'string' ? (JSON.parse(input) as unknown) : input;
  const b = obj as Partial<Backup> | null;
  if (!b || b.format !== BACKUP_FORMAT || typeof b.data !== 'object' || b.data == null) {
    throw new Error('This file is not an Open Autolog backup.');
  }
  const changes: ChangeSet = {};
  let skipped = 0;
  for (const c of COLLECTION_NAMES) {
    const rows = (b.data as Record<string, unknown>)[c];
    if (!Array.isArray(rows)) continue;
    const good: unknown[] = [];
    for (const raw of rows) {
      const parsed = COLLECTIONS[c].safeParse(raw);
      if (parsed.success) good.push(parsed.data);
      else skipped++;
    }
    if (good.length) (changes as Record<string, unknown[]>)[c] = good;
  }
  return { changes, skipped };
}
