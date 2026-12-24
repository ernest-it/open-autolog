import { MAX_ATTACHMENT_BYTES, type AttachmentMime } from './schema';

/** What a file really is, judged by its first bytes. Null for anything that is not a PDF, JPEG or PNG. */
export function sniffMime(bytes: Uint8Array): AttachmentMime | null {
  const starts = (sig: number[]) => bytes.length >= sig.length && sig.every((b, i) => bytes[i] === b);
  if (starts([0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf'; // %PDF-
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  return null;
}

export const EXTENSIONS: Record<AttachmentMime, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };

/** Why a file cannot be attached, in words for the person, or null when it can. */
export function fileProblem(bytes: Uint8Array, want: 'photo' | 'document'): string | null {
  if (bytes.length === 0) return 'This file is empty.';
  if (bytes.length > MAX_ATTACHMENT_BYTES) return 'This file is larger than 15 MB.';
  const mime = sniffMime(bytes);
  if (!mime) return want === 'photo' ? 'Choose a JPEG or PNG photo.' : 'Choose a PDF, JPEG or PNG file.';
  if (want === 'photo' && mime === 'application/pdf') return 'Choose a JPEG or PNG photo.';
  return null;
}

export function formatBytes(n: number): string {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
}

/** A file name that is safe to put in a download header or on disk. */
export function safeFileName(name: string, fallback: string): string {
  const clean = name.replace(/[\x00-\x1f\x7f"\\/:*?<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return clean && !/^\.+$/.test(clean) ? clean : fallback;
}
