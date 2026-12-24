import { useEffect, useState } from 'react';
import { Image } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import Storage from 'expo-sqlite/kv-store';
import { EXTENSIONS, fileProblem, randomId, sniffMime, type Attachment, type AttachmentMime, type AutologStore } from '@open-autolog/shared';

/**
 * Photos and documents on this phone. Every file is kept here under the id of the
 * attachment that describes it, so it opens without a connection. With a server, files
 * added here are sent up after a sync, and files added elsewhere are fetched when opened.
 */

export interface FileServer {
  baseUrl: string;
  token: string;
  username: string;
}

let server: FileServer | null = null;
export function setFileServer(s: FileServer | null) {
  server = s;
}

const dir = () => new Directory(Paths.document, 'attachments');
const fileFor = (id: string, mimeType: AttachmentMime) => new File(dir(), id + '.' + EXTENSIONS[mimeType]);
const localFile = (a: Pick<Attachment, 'id' | 'mimeType'>) => fileFor(a.id, a.mimeType);
const urlFor = (s: FileServer, id: string) => s.baseUrl + '/api/v1/files/' + encodeURIComponent(id);

export interface PickedFile {
  id: string;
  fileName: string;
  mimeType: AttachmentMime;
  size: number;
  uri: string;
}

/**
 * Lets the person choose a file and copies it into the app. Resolves null when they back out,
 * and throws with a message to show when the file cannot be used.
 */
export async function pickFile(kind: 'photo' | 'document'): Promise<PickedFile | null> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: kind === 'photo' ? ['image/jpeg', 'image/png'] : ['application/pdf', 'image/jpeg', 'image/png'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (picked.canceled || !picked.assets[0]) return null;
  const asset = picked.assets[0];
  const source = new File(asset.uri);
  try {
    const bytes = await source.bytes();
    const problem = fileProblem(bytes, kind);
    if (problem) throw new Error(problem);
    const mimeType = sniffMime(bytes)!;
    const id = randomId();
    dir().create({ intermediates: true, idempotent: true });
    const target = fileFor(id, mimeType);
    target.create({ overwrite: true });
    target.write(bytes);
    return { id, fileName: (asset.name || 'file.' + EXTENSIONS[mimeType]).slice(0, 255), mimeType, size: bytes.length, uri: target.uri };
  } finally {
    try {
      source.delete();
    } catch {
      // The picker's temporary copy; the system clears it anyway.
    }
  }
}

export function imageSize(uri: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => Image.getSize(uri, (width, height) => resolve({ width, height }), reject));
}

const downloads = new Map<string, Promise<string>>();

/** The file's place on this phone, fetching it from the server first when it was added elsewhere. */
export function ensureLocal(a: Attachment): Promise<string> {
  const file = localFile(a);
  if (file.exists) return Promise.resolve(file.uri);
  let p = downloads.get(a.id);
  if (!p) {
    p = (async () => {
      if (!server) throw new Error('This file was added on another device and this phone is not connected to a server.');
      dir().create({ intermediates: true, idempotent: true });
      try {
        await File.downloadFileAsync(urlFor(server, a.id), file, { headers: { authorization: 'Bearer ' + server.token }, idempotent: true });
        // Whatever came back must really be the kind of file it claims to be (and not an error page).
        if (sniffMime(await file.bytes()) !== a.mimeType) throw new Error('unexpected content');
      } catch {
        try {
          if (file.exists) file.delete();
        } catch {
          // nothing to clean up
        }
        throw new Error('Could not get this file from the server. It may not have been uploaded yet from the device it was added on.');
      }
      return file.uri;
    })();
    p.finally(() => downloads.delete(a.id)).catch(() => {});
    downloads.set(a.id, p);
  }
  return p;
}

/** A local address for an attachment, or null while it is being fetched or when it cannot be. */
export function useLocalFile(a: Attachment | undefined): string | null {
  const [uri, setUri] = useState<string | null>(() => (a && localFile(a).exists ? localFile(a).uri : null));
  const id = a?.id;
  useEffect(() => {
    if (!a) return setUri(null);
    let live = true;
    ensureLocal(a).then(
      (u) => live && setUri(u),
      () => live && setUri(null),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return uri;
}

/**
 * Shows a document with the phone's own viewer (Quick Look on iPhone, the PDF or photo app on
 * Android). Resolves false when nothing on the phone can show it.
 */
export async function viewFile(a: Attachment): Promise<boolean> {
  const file = new File(await ensureLocal(a));
  if (!(await file.canPreview({ mimeType: a.mimeType }))) return false;
  await file.preview({ mimeType: a.mimeType, title: a.title ?? a.fileName });
  return true;
}

const uploadedKey = (s: FileServer) => 'oa.uploaded:' + s.username + '@' + s.baseUrl;
let running = false;

/**
 * Sends files the server does not have yet, and clears out files whose attachment was deleted.
 * Runs after each sync; safe to call at any time, and never throws.
 */
export async function syncFiles(store: AutologStore): Promise<void> {
  if (running) return;
  running = true;
  try {
    const live = store.all('attachments');
    if (server) {
      const s = server;
      const raw = await Storage.getItemAsync(uploadedKey(s));
      const uploaded = new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
      let changed = false;
      for (const a of live) {
        if (uploaded.has(a.id)) continue;
        const file = localFile(a);
        if (!file.exists) {
          // It came from the server, so there is nothing to send.
          uploaded.add(a.id);
          changed = true;
          continue;
        }
        try {
          const res = await file.upload(urlFor(s, a.id), { httpMethod: 'PUT', headers: { authorization: 'Bearer ' + s.token, 'content-type': 'application/octet-stream' } });
          // 4xx other than "sign in again" will never succeed, so it is not retried forever.
          if ((res.status >= 200 && res.status < 300) || (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 408 && res.status !== 429)) {
            uploaded.add(a.id);
            changed = true;
          }
        } catch {
          // Offline: tried again after the next sync.
        }
      }
      const known = new Set(live.map((a) => a.id));
      for (const id of [...uploaded]) {
        if (!known.has(id)) {
          uploaded.delete(id);
          changed = true;
        }
      }
      if (changed) await Storage.setItemAsync(uploadedKey(s), JSON.stringify([...uploaded]));
    }
    // Files left behind by deleted attachments.
    const d = dir();
    if (d.exists) {
      const keep = new Set(live.map((a) => localFile(a).name));
      for (const entry of d.list()) {
        if (entry instanceof File && !keep.has(entry.name)) entry.delete();
      }
    }
  } catch (e) {
    console.warn('File sync failed', e);
  } finally {
    running = false;
  }
}
