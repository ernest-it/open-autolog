import { CORE_COMPLIANCE_KINDS, type ComplianceItem, type ComplianceKind, type MaintenanceRecord, type OdometerReading, type Reminder } from './schema';

/** How a deadline stands today. */
export type Status = 'ok' | 'soon' | 'expired' | 'missing';

export const DEFAULT_SOON_DAYS = 30;

/** Today's calendar date where the user is, as YYYY-MM-DD. */
export function localDay(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

function dayNumber(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return Math.round(Date.UTC(y!, m! - 1, d!) / 86_400_000);
}

/** Whole days from `today` to `day`; negative once it has passed. */
export function daysUntil(day: string, today: string): number {
  return dayNumber(day) - dayNumber(today);
}

/** A document is still valid on the day it expires. */
export function statusOf(expiresOn: string | null | undefined, today: string, soonDays = DEFAULT_SOON_DAYS): Status {
  if (!expiresOn) return 'missing';
  const left = daysUntil(expiresOn, today);
  if (left < 0) return 'expired';
  return left <= soonDays ? 'soon' : 'ok';
}

/** Adds calendar months, clamping to the end of a shorter month (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const first = new Date(Date.UTC(y!, m! - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${first.getUTCFullYear()}-${p(first.getUTCMonth() + 1)}-${p(Math.min(d!, last))}`;
}

/** The item that counts now for one kind: not renewed away, and the one that lasts longest. */
export function currentItem(items: ComplianceItem[], vehicleId: string, kind: ComplianceKind, label?: string | null): ComplianceItem | undefined {
  return items
    .filter((i) => i.vehicleId === vehicleId && i.kind === kind && !i.deletedAt && i.supersededAt == null && (label === undefined || i.label === label))
    .sort((a, b) => (a.expiresOn < b.expiresOn ? 1 : a.expiresOn > b.expiresOn ? -1 : b.updatedAt - a.updatedAt))[0];
}

export interface Badge {
  kind: ComplianceKind;
  label: string | null;
  status: Status;
  /** Days left; negative when expired, null when there is no item. */
  daysLeft: number | null;
  item: ComplianceItem | null;
}

/** Registration, inspection and insurance for a vehicle, then any other tracked items. */
export function badgesFor(items: ComplianceItem[], vehicleId: string, today: string, soonDays = DEFAULT_SOON_DAYS): Badge[] {
  const badge = (kind: ComplianceKind, label: string | null, item: ComplianceItem | undefined): Badge => ({
    kind,
    label,
    status: statusOf(item?.expiresOn, today, soonDays),
    daysLeft: item ? daysUntil(item.expiresOn, today) : null,
    item: item ?? null,
  });
  const out = CORE_COMPLIANCE_KINDS.map((kind) => badge(kind, null, currentItem(items, vehicleId, kind)));
  const labels = new Set(
    items.filter((i) => i.vehicleId === vehicleId && i.kind === 'other' && !i.deletedAt && i.supersededAt == null).map((i) => i.label),
  );
  for (const label of [...labels].sort((a, b) => (a ?? '').localeCompare(b ?? ''))) {
    out.push(badge('other', label, currentItem(items, vehicleId, 'other', label)));
  }
  return out;
}

const RANK: Record<Status, number> = { expired: 0, missing: 1, soon: 2, ok: 3 };

/** The most urgent status among a vehicle's badges. */
export function worstStatus(badges: Badge[]): Status {
  return badges.reduce<Status>((worst, b) => (RANK[b.status] < RANK[worst] ? b.status : worst), 'ok');
}

export interface ExpirySummary {
  expired: number;
  within30: number;
  within60: number;
  within90: number;
}

/** Counts current items that are expired or run out within 30, 60 and 90 days (cumulative). */
export function expirySummary(items: ComplianceItem[], vehicleIds: string[], today: string): ExpirySummary {
  const s: ExpirySummary = { expired: 0, within30: 0, within60: 0, within90: 0 };
  for (const v of vehicleIds) {
    for (const b of badgesFor(items, v, today)) {
      if (b.daysLeft == null) continue;
      if (b.daysLeft < 0) s.expired++;
      else {
        if (b.daysLeft <= 30) s.within30++;
        if (b.daysLeft <= 60) s.within60++;
        if (b.daysLeft <= 90) s.within90++;
      }
    }
  }
  return s;
}

/** Highest odometer value known for a vehicle, from readings and service records. */
export function latestOdometer(vehicleId: string, readings: OdometerReading[], records: MaintenanceRecord[]): number | null {
  let best: number | null = null;
  for (const r of readings) if (r.vehicleId === vehicleId && !r.deletedAt && (best == null || r.value > best)) best = r.value;
  for (const r of records) if (r.vehicleId === vehicleId && !r.deletedAt && r.odometer != null && (best == null || r.odometer > best)) best = r.odometer;
  return best;
}

export type ReminderState = 'done' | 'overdue' | 'due_soon' | 'upcoming';

/** A reminder is due by date or by distance, whichever comes first. */
export function reminderState(r: Reminder, today: string, odometer: number | null, soonDays = DEFAULT_SOON_DAYS, soonDistance = 500): ReminderState {
  if (r.completedOn) return 'done';
  const days = r.dueOn ? daysUntil(r.dueOn, today) : null;
  const distance = r.dueOdometer != null && odometer != null ? r.dueOdometer - odometer : null;
  if ((days != null && days < 0) || (distance != null && distance <= 0)) return 'overdue';
  if ((days != null && days <= soonDays) || (distance != null && distance <= soonDistance)) return 'due_soon';
  return 'upcoming';
}

/** Total spent per currency; amounts in different currencies are never added together. */
export function costTotals(rows: { costCents: number | null; currency: string | null; deletedAt: number | null }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    if (r.deletedAt || r.costCents == null) continue;
    const c = r.currency ?? 'USD';
    out[c] = (out[c] ?? 0) + r.costCents;
  }
  return out;
}
