import { describe, expect, it } from 'vitest';
import { AutologStore, MemoryStorage, parseBackup } from '../src';

const NOW = new Date(2026, 11, 23, 12).getTime();

async function newStore(storage = new MemoryStorage()) {
  let t = NOW;
  const store = new AutologStore(storage, { now: () => t++ });
  await store.init();
  return { store, storage };
}

describe('AutologStore', () => {
  it('works with no server and survives a restart', async () => {
    const { store, storage } = await newStore();
    const v = store.addVehicle({ name: 'Truck', year: 2019, make: 'Ford', model: 'F-150' });
    store.insert('complianceItems', {
      vehicleId: v.id, kind: 'registration', label: null, expiresOn: '2027-01-05', issuedOn: null,
      provider: null, reference: null, costCents: null, currency: null, notes: null, renewedFromId: null, supersededAt: null,
    });
    expect(await store.sync()).toBeNull();
    await store.persist();

    const again = (await newStore(storage)).store;
    expect(again.vehicles().map((x) => x.name)).toEqual(['Truck']);
    expect(again.badges(v.id).map((b) => b.status)).toEqual(['soon', 'missing', 'missing']);
    expect(again.pendingCount()).toBe(2);
  });

  it('keeps history when an item is renewed', async () => {
    const { store } = await newStore();
    const v = store.addVehicle({ name: 'Car' });
    const old = store.insert('complianceItems', {
      vehicleId: v.id, kind: 'insurance', label: null, expiresOn: '2026-12-30', issuedOn: null,
      provider: 'Acme Mutual', reference: 'POL-1', costCents: 60000, currency: 'USD', notes: null, renewedFromId: null, supersededAt: null,
    });
    const next = store.renewCompliance(old.id, { expiresOn: '2027-12-30' })!;
    expect(next.provider).toBe('Acme Mutual');
    expect(next.renewedFromId).toBe(old.id);
    expect(next.costCents).toBeNull();
    expect(store.get('complianceItems', old.id)!.supersededAt).not.toBeNull();
    const insurance = store.badges(v.id).find((b) => b.kind === 'insurance')!;
    expect(insurance.item!.id).toBe(next.id);
    expect(insurance.status).toBe('ok');
    expect(store.complianceHistory(v.id)).toHaveLength(2);
  });

  it('removes everything recorded for a deleted vehicle', async () => {
    const { store } = await newStore();
    const keep = store.addVehicle({ name: 'Keep' });
    const gone = store.addVehicle({ name: 'Gone' });
    for (const v of [keep, gone]) {
      store.insert('odometerReadings', { vehicleId: v.id, value: 1000, readOn: '2026-12-01', note: null });
      store.insert('maintenanceRecords', {
        vehicleId: v.id, title: 'Oil', category: 'oil_change', performedOn: '2026-12-02', odometer: 1200,
        costCents: null, currency: null, shop: null, notes: null,
      });
    }
    store.deleteVehicle(gone.id);
    expect(store.vehicles().map((v) => v.name)).toEqual(['Keep']);
    expect(store.all('odometerReadings').map((r) => r.vehicleId)).toEqual([keep.id]);
    expect(store.all('maintenanceRecords').map((r) => r.vehicleId)).toEqual([keep.id]);
    expect(store.odometer(keep.id)).toBe(1200);
    expect(store.odometer(gone.id)).toBeNull();
  });

  it('schedules the next reminder when a repeating one is completed', async () => {
    const { store } = await newStore();
    const v = store.addVehicle({ name: 'Car' });
    store.insert('odometerReadings', { vehicleId: v.id, value: 50000, readOn: '2026-12-20', note: null });
    const r = store.insert('reminders', {
      vehicleId: v.id, title: 'Oil change', dueOn: '2026-12-20', dueOdometer: 50000,
      repeatMonths: 6, repeatDistance: 5000, completedOn: null, notes: null,
    });
    const next = store.completeReminder(r.id)!;
    expect(store.get('reminders', r.id)!.completedOn).toBe('2026-12-23');
    expect(next.dueOn).toBe('2027-06-23');
    expect(next.dueOdometer).toBe(55000);
    expect(store.completeReminder(r.id)).toBeUndefined();

    const once = store.insert('reminders', {
      vehicleId: v.id, title: 'Recall', dueOn: null, dueOdometer: null, repeatMonths: null, repeatDistance: null, completedOn: null, notes: null,
    });
    expect(store.completeReminder(once.id)).toBeUndefined();
    expect(store.all('reminders')).toHaveLength(3);
  });

  it('restores a backup without overwriting newer local edits', async () => {
    const a = (await newStore()).store;
    const v = a.addVehicle({ name: 'Old name' });
    a.setSetting('prefs', { currency: 'USD' });
    const file = JSON.stringify(a.backup());

    const { store: b } = await newStore();
    expect(b.restoreBackup(parseBackup(file))).toBe(2);
    expect(b.vehicles()[0]!.name).toBe('Old name');
    expect(b.setting('prefs', {})).toEqual({ currency: 'USD' });

    b.update('vehicles', v.id, { name: 'New name' });
    expect(b.restoreBackup(parseBackup(file))).toBe(1); // the setting again; the vehicle is newer here
    expect(b.vehicles()[0]!.name).toBe('New name');

    expect(() => parseBackup('{"format":"something-else"}')).toThrow();
    const dirty = JSON.parse(file);
    dirty.data.vehicles.push({ id: 'bad' });
    expect(parseBackup(dirty).skipped).toBe(1);
  });
});
