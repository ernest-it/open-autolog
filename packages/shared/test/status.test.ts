import { describe, expect, it } from 'vitest';
import { addMonths, badgesFor, costTotals, daysUntil, expirySummary, latestOdometer, reminderState, statusOf, worstStatus, type ComplianceItem, type Reminder } from '../src';

const item = (over: Partial<ComplianceItem>): ComplianceItem => ({
  id: Math.random().toString(36).slice(2),
  createdAt: 1,
  updatedAt: 1,
  deletedAt: null,
  vehicleId: 'v1',
  kind: 'registration',
  label: null,
  expiresOn: '2027-01-31',
  issuedOn: null,
  provider: null,
  reference: null,
  costCents: null,
  currency: null,
  notes: null,
  renewedFromId: null,
  supersededAt: null,
  ...over,
});

describe('status', () => {
  it('counts days across month and year ends', () => {
    expect(daysUntil('2027-01-01', '2026-12-31')).toBe(1);
    expect(daysUntil('2028-03-01', '2028-02-28')).toBe(2); // leap year
    expect(daysUntil('2026-12-01', '2026-12-23')).toBe(-22);
  });

  it('is valid on the expiry day and expired the day after', () => {
    expect(statusOf('2026-12-23', '2026-12-23')).toBe('soon');
    expect(statusOf('2026-12-22', '2026-12-23')).toBe('expired');
    expect(statusOf('2027-01-22', '2026-12-23')).toBe('soon'); // 30 days
    expect(statusOf('2027-01-23', '2026-12-23')).toBe('ok'); // 31 days
    expect(statusOf(null, '2026-12-23')).toBe('missing');
  });

  it('adds months and clamps to the month end', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
    expect(addMonths('2026-12-23', 12)).toBe('2027-12-23');
  });

  it('builds the three core badges, using the item that is current', () => {
    const items = [
      item({ kind: 'registration', expiresOn: '2026-06-30', supersededAt: 5 }),
      item({ kind: 'registration', expiresOn: '2027-06-30' }),
      item({ kind: 'insurance', expiresOn: '2026-12-30' }),
      item({ kind: 'insurance', expiresOn: '2027-12-30', deletedAt: 9 }),
      item({ kind: 'registration', expiresOn: '2020-01-01', vehicleId: 'other' }),
      item({ kind: 'other', label: 'Parking permit', expiresOn: '2026-12-01' }),
    ];
    const b = badgesFor(items, 'v1', '2026-12-23');
    expect(b.map((x) => [x.kind, x.status, x.daysLeft])).toEqual([
      ['registration', 'ok', 189],
      ['inspection', 'missing', null],
      ['insurance', 'soon', 7],
      ['other', 'expired', -22],
    ]);
    expect(b[3]!.label).toBe('Parking permit');
    expect(worstStatus(b)).toBe('expired');
    expect(worstStatus(b.slice(0, 3))).toBe('missing');
  });

  it('summarises what runs out in 30, 60 and 90 days', () => {
    const items = [
      item({ kind: 'registration', expiresOn: '2026-12-01' }), // expired
      item({ kind: 'inspection', expiresOn: '2027-01-10' }), // 18 days
      item({ kind: 'insurance', expiresOn: '2027-02-10' }), // 49 days
      item({ vehicleId: 'v2', kind: 'registration', expiresOn: '2027-03-15' }), // 82 days
      item({ vehicleId: 'v2', kind: 'insurance', expiresOn: '2028-01-01' }),
    ];
    expect(expirySummary(items, ['v1', 'v2'], '2026-12-23')).toEqual({ expired: 1, within30: 1, within60: 2, within90: 3 });
  });

  it('takes the highest odometer value from readings and service records', () => {
    const base = { createdAt: 1, updatedAt: 1, deletedAt: null, vehicleId: 'v1' };
    const readings = [
      { ...base, id: 'a', value: 41000, readOn: '2026-10-01', note: null },
      { ...base, id: 'b', value: 99999, readOn: '2026-10-02', note: null, deletedAt: 3 },
    ];
    const records = [
      { ...base, id: 'c', title: 'Oil', category: 'oil_change' as const, performedOn: '2026-11-01', odometer: 42500, costCents: 6000, currency: 'USD', shop: null, notes: null },
    ];
    expect(latestOdometer('v1', readings, records)).toBe(42500);
    expect(latestOdometer('nope', readings, records)).toBeNull();
    expect(costTotals([...records, { costCents: 500, currency: 'EUR', deletedAt: null }, { costCents: 100, currency: 'USD', deletedAt: 1 }])).toEqual({ USD: 6000, EUR: 500 });
  });

  it('treats a reminder as due by date or distance, whichever comes first', () => {
    const r = (over: Partial<Reminder>): Reminder => ({
      id: 'r', createdAt: 1, updatedAt: 1, deletedAt: null, vehicleId: 'v1', title: 'Oil change',
      dueOn: null, dueOdometer: null, repeatMonths: null, repeatDistance: null, completedOn: null, notes: null, ...over,
    });
    expect(reminderState(r({ dueOn: '2027-06-01', dueOdometer: 45000 }), '2026-12-23', 45010)).toBe('overdue');
    expect(reminderState(r({ dueOn: '2027-06-01', dueOdometer: 45000 }), '2026-12-23', 44700)).toBe('due_soon');
    expect(reminderState(r({ dueOn: '2027-06-01', dueOdometer: 45000 }), '2026-12-23', 40000)).toBe('upcoming');
    expect(reminderState(r({ dueOn: '2026-12-01' }), '2026-12-23', null)).toBe('overdue');
    expect(reminderState(r({ dueOn: '2026-12-01', completedOn: '2026-12-02' }), '2026-12-23', null)).toBe('done');
  });
});
