import { useEffect, useState } from 'react';
import { EXTENSIONS, safeFileName, type Attachment } from '@open-autolog/shared';
import { loadAuth } from './state';

const authHeader = (): Record<string, string> => {
  const auth = loadAuth();
  return auth ? { authorization: 'Bearer ' + auth.token } : {};
};

/** Sends a file's bytes to the server under the id of the attachment that describes it. */
export async function uploadFile(id: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  const res = await fetch('/api/v1/files/' + encodeURIComponent(id), {
    method: 'PUT',
    headers: { 'content-type': 'application/octet-stream', ...authHeader() },
    body: bytes,
  });
  if (res.ok) return;
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new Error(res.status === 413 ? 'This file is larger than 15 MB.' : (body?.error ?? 'The upload failed (HTTP ' + res.status + ').'));
}

// Files need the sign-in token, so an <img> cannot load them by address: they are
// fetched once and handed to the page as a local blob.
const blobs = new Map<string, Promise<Blob>>();

function fetchBlob(id: string): Promise<Blob> {
  let p = blobs.get(id);
  if (!p) {
    p = fetch('/api/v1/files/' + encodeURIComponent(id), { headers: authHeader() }).then((res) => {
      if (!res.ok) throw new Error(res.status === 404 ? 'This file has not reached the server yet. Open the device it was added on so it can upload.' : 'Could not load the file (HTTP ' + res.status + ').');
      return res.blob();
    });
    p.catch(() => blobs.delete(id));
    blobs.set(id, p);
  }
  return p;
}

/** Use right after an upload, so the new file shows without a round trip. */
export function rememberFile(id: string, bytes: Uint8Array<ArrayBuffer>, mimeType: string) {
  blobs.set(id, Promise.resolve(new Blob([bytes], { type: mimeType })));
}

const urls = new Map<string, string>();

/** A local address for a stored image, or null while it loads or when it cannot be loaded. */
export function useFileUrl(id: string | undefined): string | null {
  const [url, setUrl] = useState<string | null>(id ? (urls.get(id) ?? null) : null);
  useEffect(() => {
    if (!id) return setUrl(null);
    const known = urls.get(id);
    if (known) return setUrl(known);
    let live = true;
    setUrl(null);
    fetchBlob(id)
      .then((blob) => {
        const u = urls.get(id) ?? URL.createObjectURL(blob);
        urls.set(id, u);
        if (live) setUrl(u);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id]);
  return url;
}

/** Saves a document to the person's computer. Nothing is opened inside the page. */
export async function downloadAttachment(a: Attachment): Promise<void> {
  const blob = await fetchBlob(a.id);
  const ext = EXTENSIONS[a.mimeType];
  const name = safeFileName(a.fileName, 'file.' + ext);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([blob], { type: 'application/octet-stream' }));
  link.download = /\.(pdf|jpe?g|png)$/i.test(name) ? name : name + '.' + ext;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/**
 * Shows a PDF in a new browser tab, using the browser's own PDF viewer. The tab is opened
 * straight away (browsers block tabs opened later, after the file has loaded) and pointed
 * at the file once it is here. Resolves false when the browser refused to open a tab.
 */
export async function viewPdf(a: Attachment): Promise<boolean> {
  const tab = window.open('about:blank', '_blank');
  if (!tab) return false;
  try {
    tab.opener = null;
    tab.document.title = a.title || a.fileName;
    const blob = await fetchBlob(a.id);
    // Typed as a PDF here, whatever the server said, so the browser can only ever treat it as one.
    tab.location.replace(URL.createObjectURL(new Blob([blob], { type: 'application/pdf' })));
    return true;
  } catch (e) {
    tab.close();
    throw e;
  }
}

export async function readBytes(file: File): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await file.arrayBuffer());
}

/** Pixel size of an image file. */
export async function imageSize(bytes: Uint8Array<ArrayBuffer>, mimeType: string): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mimeType }));
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return size;
}
