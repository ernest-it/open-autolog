import fs from 'node:fs';
import path from 'node:path';
import { EXTENSIONS, safeFileName, sniffMime, type AttachmentMime } from '@open-autolog/shared';
import type { DB } from './db';

/** File ids are chosen by clients, so only plain characters may reach a path. */
export const FILE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface StoredFile {
  id: string;
  mimeType: AttachmentMime;
  size: number;
}

/** Photos and documents on disk, one folder per account, with a row per file in the database. */
export class FileStore {
  constructor(
    private db: DB,
    private dir: string,
    private quotaBytes: number,
  ) {}

  private userDir(userId: string) {
    // User ids are UUIDs made by this server; checked anyway, since this becomes a path.
    if (!FILE_ID.test(userId)) throw new Error('bad user id');
    return path.join(this.dir, userId);
  }

  private pathOf(userId: string, id: string) {
    if (!FILE_ID.test(id)) throw new Error('bad file id');
    return path.join(this.userDir(userId), id);
  }

  info(userId: string, id: string): StoredFile | undefined {
    return this.db.prepare('SELECT id, mimeType, size FROM files WHERE userId = ? AND id = ?').get(userId, id) as StoredFile | undefined;
  }

  used(userId: string): number {
    return (this.db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM files WHERE userId = ?').get(userId) as { n: number }).n;
  }

  /** Stores a file. Returns 'type' when it is not a PDF, JPEG or PNG, and 'quota' when the account is full. */
  put(userId: string, id: string, bytes: Buffer): StoredFile | 'type' | 'quota' {
    const mimeType = sniffMime(bytes);
    if (!mimeType) return 'type';
    const replaced = this.info(userId, id)?.size ?? 0;
    if (this.used(userId) - replaced + bytes.length > this.quotaBytes) return 'quota';
    const file = this.pathOf(userId, id);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // Written beside the target and renamed, so a crash never leaves half a file under the real name.
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, bytes);
    fs.renameSync(tmp, file);
    this.db
      .prepare(
        'INSERT INTO files (userId, id, mimeType, size, createdAt) VALUES (?, ?, ?, ?, ?) ' +
          'ON CONFLICT (userId, id) DO UPDATE SET mimeType = excluded.mimeType, size = excluded.size',
      )
      .run(userId, id, mimeType, bytes.length, Date.now());
    return { id, mimeType, size: bytes.length };
  }

  read(userId: string, id: string): { file: StoredFile; bytes: Buffer } | undefined {
    const file = this.info(userId, id);
    if (!file) return undefined;
    try {
      return { file, bytes: fs.readFileSync(this.pathOf(userId, id)) };
    } catch {
      return undefined;
    }
  }

  remove(userId: string, id: string) {
    this.db.prepare('DELETE FROM files WHERE userId = ? AND id = ?').run(userId, id);
    fs.rmSync(this.pathOf(userId, id), { force: true });
  }

  /** Removes the files whose attachment was deleted. Called after a sync that touched attachments. */
  removeOrphans(userId: string) {
    const gone = this.db
      .prepare('SELECT f.id FROM files f JOIN attachments a ON a.userId = f.userId AND a.id = f.id WHERE f.userId = ? AND a.deletedAt IS NOT NULL')
      .all(userId) as { id: string }[];
    for (const g of gone) this.remove(userId, g.id);
    return gone.length;
  }

  /** Removes everything an account stored. Its rows go with the account (ON DELETE CASCADE). */
  removeUser(userId: string) {
    fs.rmSync(this.userDir(userId), { recursive: true, force: true });
  }

  /** The name to offer when a file is downloaded: the one it was uploaded with when known. */
  downloadName(userId: string, file: StoredFile): string {
    const row = this.db.prepare('SELECT fileName FROM attachments WHERE userId = ? AND id = ?').get(userId, file.id) as { fileName: string | null } | undefined;
    const ext = EXTENSIONS[file.mimeType];
    const name = safeFileName(row?.fileName ?? '', 'file.' + ext);
    return name.toLowerCase().endsWith('.' + ext) || (ext === 'jpg' && name.toLowerCase().endsWith('.jpeg')) ? name : name + '.' + ext;
  }
}
