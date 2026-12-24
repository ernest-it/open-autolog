import { kindName, reminderState, type Status } from '@open-autolog/shared';
import { navigate } from '../router';
import { useStore } from '../state';
import { StatusPill, describeDays, formatDay, formatNumber } from '../ui';

interface Row {
  key: string;
  vehicleId: string;
  vehicle: string;
  title: string;
  /** Sort key: the due day, or a far-future day for things due by distance only. */
  day: string;
  when: string;
  status: Status;
  text: string;
}

/** Everything with a date, across all vehicles, most urgent first. */
export function UpcomingPage() {
  const store = useStore();
  const today = store.today();
  const rows: Row[] = [];
  const missing: { vehicleId: string; vehicle: string; what: string }[] = [];

  for (const v of store.vehicles()) {
    for (const b of store.badges(v.id)) {
      if (!b.item) {
        missing.push({ vehicleId: v.id, vehicle: v.name, what: kindName(b.kind, b.label) });
        continue;
      }
      rows.push({
        key: b.item.id, vehicleId: v.id, vehicle: v.name, title: kindName(b.kind, b.label), day: b.item.expiresOn,
        when: formatDay(b.item.expiresOn), status: b.status, text: describeDays(b.status, b.daysLeft),
      });
    }
    const odometer = store.odometer(v.id);
    for (const r of store.all('reminders')) {
      if (r.vehicleId !== v.id || r.completedOn) continue;
      const state = reminderState(r, today, odometer);
      rows.push({
        key: r.id, vehicleId: v.id, vehicle: v.name, title: r.title,
        day: state === 'overdue' ? (r.dueOn && r.dueOn < today ? r.dueOn : today) : (r.dueOn ?? '9999-12-31'),
        when: [r.dueOn ? formatDay(r.dueOn) : null, r.dueOdometer != null ? formatNumber(r.dueOdometer) + ' ' + v.odometerUnit : null].filter(Boolean).join(' or '),
        status: state === 'overdue' ? 'expired' : state === 'due_soon' ? 'soon' : 'ok',
        text: state === 'overdue' ? 'Overdue' : state === 'due_soon' ? 'Due soon' : 'Upcoming',
      });
    }
  }
  rows.sort((a, b) => a.day.localeCompare(b.day) || a.vehicle.localeCompare(b.vehicle));

  return (
    <div className="page">
      <h1>Upcoming</h1>
      {rows.length === 0 && <p className="muted">Nothing has a date yet. Add expiry dates and reminders on a vehicle and they show up here, soonest first.</p>}
      {rows.length > 0 && (
        <ul className="list">
          {rows.map((r) => (
            <li key={r.key}>
              <button className="list-btn" onClick={() => navigate('vehicles/' + r.vehicleId)}>
                <span>
                  <strong>{r.title}</strong> <span className="muted">· {r.vehicle}</span>
                  <br />
                  <span className="muted small">{r.when}</span>
                </span>
                <StatusPill status={r.status} text={r.text} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {missing.length > 0 && (
        <>
          <h2>No date added</h2>
          <ul className="list">
            {missing.map((m) => (
              <li key={m.vehicleId + m.what}>
                <button className="list-btn" onClick={() => navigate('vehicles/' + m.vehicleId)}>
                  <span>
                    <strong>{m.what}</strong> <span className="muted">· {m.vehicle}</span>
                  </span>
                  <StatusPill status="missing" text="Not added" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
