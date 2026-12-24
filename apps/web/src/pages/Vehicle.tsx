import { useState } from 'react';
import { costTotals, kindName, reminderState, type ComplianceKind, type Reminder, type ReminderState, type Status } from '@open-autolog/shared';
import { navigate } from '../router';
import { useStore } from '../state';
import { ComplianceForm, MaintenanceForm, OdometerForm, ReminderForm, VehicleForm } from '../forms';
import { Icon } from '../icons';
import { StatusPill, describeDays, formatDay, formatMoney, formatNumber, vehicleSubtitle } from '../ui';

type Open =
  | { t: 'vehicle' }
  | { t: 'compliance'; kind: ComplianceKind; id?: string }
  | { t: 'maintenance'; id?: string }
  | { t: 'odometer' }
  | { t: 'reminder'; id?: string };

const REMINDER_PILL: Record<ReminderState, { status: Status; text: string }> = {
  overdue: { status: 'expired', text: 'Overdue' },
  due_soon: { status: 'soon', text: 'Due soon' },
  upcoming: { status: 'ok', text: 'Upcoming' },
  done: { status: 'missing', text: 'Done' },
};
const ORDER: ReminderState[] = ['overdue', 'due_soon', 'upcoming', 'done'];

export function VehiclePage({ id }: { id: string }) {
  const store = useStore();
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const v = store.get('vehicles', id);
  if (!v || v.deletedAt) {
    return (
      <div className="page">
        <a className="back" href="#/vehicles">
          <Icon name="back" /> Vehicles
        </a>
        <p className="muted">This vehicle is no longer here.</p>
      </div>
    );
  }
  const today = store.today();
  const odometer = store.odometer(id);
  const badges = store.badges(id);
  const records = store.all('maintenanceRecords').filter((r) => r.vehicleId === id).sort((a, b) => (a.performedOn < b.performedOn ? 1 : -1));
  const reminders = store
    .all('reminders')
    .filter((r) => r.vehicleId === id && !r.completedOn)
    .map((r) => ({ r, state: reminderState(r, today, odometer) }))
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || (a.r.dueOn ?? '9').localeCompare(b.r.dueOn ?? '9'));
  const totals = costTotals([...records, ...store.all('complianceItems').filter((c) => c.vehicleId === id)]);
  const sub = vehicleSubtitle(v);
  const dueText = (r: Reminder) =>
    [r.dueOn ? formatDay(r.dueOn) : null, r.dueOdometer != null ? formatNumber(r.dueOdometer) + ' ' + v.odometerUnit : null].filter(Boolean).join(' or ') || 'No due date';

  return (
    <div className="page wide">
      <a className="back" href="#/vehicles">
        <Icon name="back" /> Vehicles
      </a>
      <div className="section-head">
        <h1 className="with-sub">{v.name}</h1>
        <button onClick={() => setOpen({ t: 'vehicle' })}>Edit</button>
      </div>
      <p className="subtitle">
        {[sub || null, v.color, v.plate ? 'Plate ' + [v.plate, v.plateRegion].filter(Boolean).join(' · ') : null, v.vin ? 'VIN ' + v.vin : null].filter(Boolean).join(' · ') || 'No details yet'}
      </p>

      <div className="columns">
        <div>
          <div className="section-head">
            <h2>Must not expire</h2>
            <button className="ghost small" onClick={() => setOpen({ t: 'compliance', kind: 'other' })}>
              Track something else
            </button>
          </div>
          <ul className="list">
            {badges.map((b) => (
              <li key={b.kind + (b.label ?? '')}>
                <button className="list-btn" onClick={() => setOpen({ t: 'compliance', kind: b.kind, id: b.item?.id })}>
                  <span>
                    <strong>{kindName(b.kind, b.label)}</strong>
                    <br />
                    <span className="muted small">{b.item ? 'Until ' + formatDay(b.item.expiresOn) : 'Add the expiry date'}</span>
                  </span>
                  <StatusPill status={b.status} text={describeDays(b.status, b.daysLeft)} />
                </button>
              </li>
            ))}
          </ul>

          <div className="section-head">
            <h2>Reminders</h2>
            <button className="ghost small" onClick={() => setOpen({ t: 'reminder' })}>
              Add a reminder
            </button>
          </div>
          {reminders.length ? (
            <ul className="list">
              {reminders.map(({ r, state }) => (
                <li key={r.id} className="row nowrap">
                  <button className="list-btn" onClick={() => setOpen({ t: 'reminder', id: r.id })}>
                    <span>
                      <strong>{r.title}</strong>
                      <br />
                      <span className="muted small">{dueText(r)}</span>
                    </span>
                    <StatusPill status={REMINDER_PILL[state].status} text={REMINDER_PILL[state].text} />
                  </button>
                  <button className="soft small" onClick={() => store.completeReminder(r.id)} aria-label={'Mark ' + r.title + ' done'}>
                    Done
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Nothing to remember yet. Oil changes and tire rotations go here.</p>
          )}
        </div>

        <div>
          <div className="section-head">
            <h2>Odometer</h2>
            <button className="ghost small" onClick={() => setOpen({ t: 'odometer' })}>
              Update
            </button>
          </div>
          <div className="card big-number">{odometer != null ? formatNumber(odometer) + ' ' + v.odometerUnit : 'Not recorded'}</div>

          <div className="section-head">
            <h2>Service history</h2>
            <button className="ghost small" onClick={() => setOpen({ t: 'maintenance' })}>
              Add a record
            </button>
          </div>
          {records.length ? (
            <ul className="list">
              {records.map((r) => (
                <li key={r.id}>
                  <button className="list-btn" onClick={() => setOpen({ t: 'maintenance', id: r.id })}>
                    <span>
                      <strong>{r.title}</strong>
                      <br />
                      <span className="muted small">
                        {[formatDay(r.performedOn), r.odometer != null ? formatNumber(r.odometer) + ' ' + v.odometerUnit : null, r.shop].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {r.costCents != null && <strong>{formatMoney(r.costCents, r.currency ?? 'USD')}</strong>}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No service recorded yet.</p>
          )}

          {Object.keys(totals).length > 0 && (
            <div className="card">
              <p className="eyebrow">Total spent</p>
              {Object.entries(totals).map(([currency, cents]) => (
                <div key={currency} className="big-number">
                  {formatMoney(cents, currency)}
                </div>
              ))}
            </div>
          )}
          {v.notes && (
            <div className="card">
              <p className="eyebrow">Notes</p>
              <p className="notes">{v.notes}</p>
            </div>
          )}
        </div>
      </div>

      {open?.t === 'vehicle' && <VehicleForm id={id} onClose={close} onDeleted={() => navigate('vehicles')} />}
      {open?.t === 'compliance' && <ComplianceForm vehicleId={id} kind={open.kind} id={open.id} onClose={close} />}
      {open?.t === 'maintenance' && <MaintenanceForm vehicleId={id} id={open.id} onClose={close} />}
      {open?.t === 'odometer' && <OdometerForm vehicleId={id} onClose={close} />}
      {open?.t === 'reminder' && <ReminderForm vehicleId={id} id={open.id} onClose={close} />}
    </div>
  );
}
