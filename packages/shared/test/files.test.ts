import { describe, expect, it } from 'vitest';
import { fileProblem, formatBytes, safeFileName, sniffMime } from '../src/files';
import { MAX_ATTACHMENT_BYTES } from '../src/schema';
import { AutologStore, MemoryStorage } from '../src/store';

const bytes = (...b: number[]) => new Uint8Array(b);
const text = (s: string) => new TextEncoder().encode(s);
export const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0);
export const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0);
export const PDF = text('%PDF-1.7\n%%EOF');

describe('files', () => {
  it('judges a file by its first bytes, not its name', () => {
    expect(sniffMime(PNG)).toBe('image/png');
    expect(sniffMime(JPEG)).toBe('image/jpeg');
    expect(sniffMime(PDF)).toBe('application/pdf');
    expect(sniffMime(text('<html><script>alert(1)</script>'))).toBeNull();
    expect(sniffMime(text('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniffMime(text('GIF89a'))).toBeNull();
    expect(sniffMime(bytes())).toBeNull();
    expect(sniffMime(bytes(0x89, 0x50))).toBeNull();
  });

  it('explains what is wrong with a file', () => {
    expect(fileProblem(PDF, 'document')).toBeNull();
    expect(fileProblem(PNG, 'photo')).toBeNull();
    expect(fileProblem(PDF, 'photo')).toMatch(/JPEG or PNG photo/);
    expect(fileProblem(text('hello'), 'document')).toMatch(/PDF, JPEG or PNG/);
    expect(fileProblem(bytes(), 'document')).toMatch(/empty/);
    const big = new Uint8Array(MAX_ATTACHMENT_BYTES + 1);
    big.set(PDF);
    expect(fileProblem(big, 'document')).toMatch(/15 MB/);
  });

  it('makes names safe for a download header and sizes readable', () => {
    expect(safeFileName('insurance card.pdf', 'x')).toBe('insurance card.pdf');
    expect(safeFileName('a"b\r\nSet-Cookie: x=1', 'x')).toBe('a b Set-Cookie x=1');
    expect(safeFileName('../../etc/passwd', 'x')).toBe('.. .. etc passwd');
    expect(safeFileName('..', 'file.pdf')).toBe('file.pdf');
    expect(safeFileName('', 'file.pdf')).toBe('file.pdf');
    expect(formatBytes(900)).toBe('900 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
  });

  it('finds the document that proves an expiry item, also after a renewal', async () => {
    let t = 1000;
    const store = new AutologStore(new MemoryStorage(), { now: () => t++ });
    await store.init();
    const car = store.addVehicle({ name: 'Car' });
    const doc = (title: string, complianceItemId: string | null) =>
      store.insert('attachments', { vehicleId: car.id, kind: 'document', title, complianceItemId, fileName: title + '.pdf', mimeType: 'application/pdf', size: 30, width: null, height: null, cropLeft: null, cropTop: null, cropWidth: null, cropHeight: null });
    const blank = { label: null, issuedOn: null, provider: null, reference: null, costCents: null, currency: null, notes: null, renewedFromId: null, supersededAt: null };
    const insurance = store.insert('complianceItems', { ...blank, vehicleId: car.id, kind: 'insurance', expiresOn: '2027-01-01' });
    const registration = store.insert('complianceItems', { ...blank, vehicleId: car.id, kind: 'registration', expiresOn: '2027-01-01' });
    doc('Old card', insurance.id);
    doc('Loose paper', null);
    expect(store.documentsFor(insurance).map((d) => d.title)).toEqual(['Old card']);
    expect(store.documentsFor(registration)).toEqual([]);

    const renewed = store.renewCompliance(insurance.id, { expiresOn: '2028-01-01' })!;
    expect(store.documentsFor(renewed).map((d) => d.title)).toEqual(['Old card']);
    doc('New card', renewed.id);
    expect(store.documentsFor(renewed).map((d) => d.title)).toEqual(['New card', 'Old card']);
  });

  it('keeps one photo per vehicle and removes files with the vehicle', async () => {
    let t = 1000;
    const store = new AutologStore(new MemoryStorage(), { now: () => t++ });
    await store.init();
    const car = store.addVehicle({ name: 'Car' });
    const first = store.setPhoto(car.id, { fileName: 'a.jpg', mimeType: 'image/jpeg', size: 10, width: 1600, height: 1200 });
    store.setCrop(first.id, { left: 0.1, top: 0.2, width: 0.5, height: 0.375 });
    expect(store.photo(car.id)).toMatchObject({ id: first.id, cropLeft: 0.1, cropHeight: 0.375 });
    store.setCrop(first.id, null);
    expect(store.photo(car.id)!.cropWidth).toBeNull();

    const second = store.setPhoto(car.id, { fileName: 'b.png', mimeType: 'image/png', size: 20, width: 800, height: 800 });
    expect(store.photo(car.id)!.id).toBe(second.id);
    expect(store.get('attachments', first.id)).toBeUndefined();
    expect(store.all('attachments', true).find((a) => a.id === first.id)!.deletedAt).not.toBeNull();

    store.insert('attachments', { vehicleId: car.id, kind: 'document', title: 'Insurance card', complianceItemId: null, fileName: 'card.pdf', mimeType: 'application/pdf', size: 30, width: null, height: null, cropLeft: null, cropTop: null, cropWidth: null, cropHeight: null });
    expect(store.documents(car.id).map((d) => d.title)).toEqual(['Insurance card']);
    store.deleteVehicle(car.id);
    expect(store.all('attachments')).toEqual([]);
  });
});
