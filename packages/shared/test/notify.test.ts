import { describe, expect, it } from 'vitest';
import { AutologStore, MemoryStorage, planNotices } from '../src';

describe('planNotices', () => {
  it('plans the lead-up to each expiry and skips days already gone', async () => {
    const store = new AutologStore(new MemoryStorage(), { now: () => new Date(2026, 11, 23, 12).getTime() });
    await store.init();
    const v = store.addVehicle({ name: 'Truck' });
    const add = (kind: 'registration' | 'insurance', expiresOn: string) =>
      store.insert('complianceItems', {
        vehicleId: v.id, kind, label: null, expiresOn, issuedOn: null, provider: null, reference: null,
        costCents: null, currency: null, notes: null, renewedFromId: null, supersededAt: null,
      });
    add('registration', '2026-12-30'); // 7 days away: the 30-day notice is in the past
    add('insurance', '2026-12-01'); // already expired: nothing to plan
    store.insert('reminders', { vehicleId: v.id, title: 'Rotate tires', dueOn: '2027-01-02', dueOdometer: null, repeatMonths: null, repeatDistance: null, completedOn: null, notes: null });
    const plan = planNotices(store.all('vehicles'), store.all('complianceItems'), store.all('reminders'), '2026-12-23');
    expect(plan.map((p) => [p.day, p.title])).toEqual([
      ['2026-12-23', 'Truck: registration expires in 7 days'],
      ['2026-12-29', 'Truck: registration expires tomorrow'],
      ['2026-12-30', 'Truck: registration expires today'],
      ['2027-01-02', 'Truck: Rotate tires'],
    ]);
    store.update('vehicles', v.id, { archived: true });
    expect(planNotices(store.all('vehicles'), store.all('complianceItems'), store.all('reminders'), '2026-12-23')).toEqual([]);
  });
});
