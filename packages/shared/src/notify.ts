import type { ComplianceItem, Reminder, Vehicle } from './schema';
import { badgesFor, daysUntil } from './status';

export interface PlannedNotice {
  /** Stable id, so rescheduling replaces rather than duplicates. */
  id: string;
  /** Calendar day to show it on, YYYY-MM-DD. */
  day: string;
  title: string;
  body: string;
}

const KIND_NAMES: Record<ComplianceItem['kind'], string> = {
  registration: 'Registration',
  inspection: 'Inspection',
  insurance: 'Insurance',
  other: 'Item',
};

export function kindName(kind: ComplianceItem['kind'], label?: string | null): string {
  return kind === 'other' ? label || 'Other' : KIND_NAMES[kind];
}

function shiftDay(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

/**
 * The notices to schedule from today on: 30, 7 and 1 day before each current item
 * expires and on the day itself, plus the due day of each open reminder. Soonest first,
 * capped because phones limit how many can be queued.
 */
export function planNotices(vehicles: Vehicle[], items: ComplianceItem[], reminders: Reminder[], today: string, limit = 48): PlannedNotice[] {
  const out: PlannedNotice[] = [];
  for (const v of vehicles) {
    if (v.deletedAt || v.archived) continue;
    for (const b of badgesFor(items, v.id, today)) {
      if (!b.item) continue;
      const what = kindName(b.kind, b.label);
      for (const before of [30, 7, 1, 0]) {
        const day = shiftDay(b.item.expiresOn, -before);
        if (daysUntil(day, today) < 0) continue;
        out.push({
          id: `c:${b.item.id}:${before}`,
          day,
          title: `${v.name}: ${what.toLowerCase()} ${before === 0 ? 'expires today' : before === 1 ? 'expires tomorrow' : `expires in ${before} days`}`,
          body: `${what} for ${v.name} runs out on ${b.item.expiresOn}.`,
        });
      }
    }
    for (const r of reminders) {
      if (r.vehicleId !== v.id || r.deletedAt || r.completedOn || !r.dueOn || daysUntil(r.dueOn, today) < 0) continue;
      out.push({ id: `r:${r.id}`, day: r.dueOn, title: `${v.name}: ${r.title}`, body: 'Due today.' });
    }
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.id.localeCompare(b.id))).slice(0, limit);
}
