import { useState, type ReactNode } from 'react';
import {
  MAINTENANCE_CATEGORIES,
  ODOMETER_UNITS,
  addMonths,
  kindName,
  fileProblem,
  normalizeVin,
  randomId,
  sniffMime,
  type ComplianceKind,
  type MaintenanceCategory,
  vinProblem,
  type OdometerUnit,
  type VinDetails,
} from '@open-autolog/shared';
import { useDialog } from './dialog';
import { readBytes, rememberFile, uploadFile } from './files';
import { api, usePrefs, useStore } from './state';
import { Modal, formatDay, formatNumber, parseMoney, parseWhole } from './ui';

const orNull = (s: string) => (s.trim() ? s.trim() : null);
const moneyText = (cents: number | null) => (cents == null ? '' : (cents / 100).toFixed(2));

function FormModal({
  title,
  onClose,
  onSave,
  canSave,
  onDelete,
  deleteLabel,
  children,
}: {
  title: string;
  onClose: () => void;
  onSave: () => void;
  canSave: boolean;
  onDelete?: () => void;
  deleteLabel?: string;
  children: ReactNode;
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (canSave) onSave();
        }}
      >
        {children}
        <div className="dialog-actions">
          {onDelete && (
            <button type="button" className="ghost danger push-left" onClick={onDelete}>
              {deleteLabel ?? 'Delete'}
            </button>
          )}
          <button type="button" className="ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!canSave}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ---- vehicle ----------------------------------------------------------------

export function VehicleForm({ id, onClose, onSaved, onDeleted }: { id?: string; onClose: () => void; onSaved?: (id: string) => void; onDeleted?: () => void }) {
  const store = useStore();
  const prefs = usePrefs();
  const dialog = useDialog();
  const v = id ? store.get('vehicles', id) : undefined;
  const [name, setName] = useState(v?.name ?? '');
  const [year, setYear] = useState(v?.year ? String(v.year) : '');
  const [make, setMake] = useState(v?.make ?? '');
  const [model, setModel] = useState(v?.model ?? '');
  const [trim, setTrim] = useState(v?.trim ?? '');
  const [color, setColor] = useState(v?.color ?? '');
  const [plate, setPlate] = useState(v?.plate ?? '');
  const [plateRegion, setPlateRegion] = useState(v?.plateRegion ?? '');
  const [vin, setVin] = useState(v?.vin ?? '');
  const [unit, setUnit] = useState<OdometerUnit>(v?.odometerUnit ?? prefs.odometerUnit);
  const [notes, setNotes] = useState(v?.notes ?? '');
  const [looking, setLooking] = useState(false);
  const [lookup, setLookup] = useState<{ ok: boolean; text: string } | null>(null);

  const lookUpVin = async () => {
    setLooking(true);
    setLookup(null);
    try {
      const problem = vinProblem(vin);
      if (problem) throw new Error(problem);
      // Asked through this server: the web UI is only allowed to talk to its own server.
      const d = await api<VinDetails>('/api/v1/vin/' + encodeURIComponent(normalizeVin(vin)));
      setVin(d.vin);
      const found = { year: d.year ? String(d.year) : '', make: d.make ?? '', model: d.model ?? '', trim: d.trim ?? '' };
      const typed = { year: year.trim(), make: make.trim(), model: model.trim(), trim: trim.trim() };
      const fill = (replace: boolean) => {
        if (found.year && (replace || !typed.year)) setYear(found.year);
        if (found.make && (replace || !typed.make)) setMake(found.make);
        if (found.model && (replace || !typed.model)) setModel(found.model);
        if (found.trim && (replace || !typed.trim)) setTrim(found.trim);
      };
      const keys = ['year', 'make', 'model', 'trim'] as const;
      const differs = keys.some((k) => found[k] && typed[k] && found[k].toLowerCase() !== typed[k].toLowerCase());
      fill(false);
      const title = [found.year, found.make, found.model, found.trim].filter(Boolean).join(' ');
      setLookup({ ok: !d.warning, text: [[title, ...d.extras].join(' · '), d.warning].filter(Boolean).join(' ') });
      if (differs && (await dialog.confirm({ title: 'Replace what you typed?', message: 'NHTSA says this VIN is a ' + title + '.', confirmText: 'Replace', cancelText: 'Keep mine' }))) fill(true);
    } catch (e) {
      setLookup({ ok: false, text: (e as Error).message || 'The lookup failed. Try again.' });
    } finally {
      setLooking(false);
    }
  };

  const y = parseWhole(year);
  const yearOk = !year.trim() || (y != null && y >= 1886 && y <= 2200);
  // A name is optional when the make and model say enough.
  const fallbackName = [year.trim(), make.trim(), model.trim()].filter(Boolean).join(' ');
  const finalName = name.trim() || fallbackName;

  const save = () => {
    const data = {
      name: finalName, year: y, make: orNull(make), model: orNull(model), trim: orNull(trim), color: orNull(color),
      plate: orNull(plate), plateRegion: orNull(plateRegion), vin: orNull(normalizeVin(vin)), odometerUnit: unit, notes: orNull(notes),
    };
    const saved = v ? store.update('vehicles', v.id, data) : store.addVehicle(data);
    onClose();
    if (saved) onSaved?.(saved.id);
  };

  return (
    <FormModal
      title={v ? 'Edit vehicle' : 'New vehicle'}
      onClose={onClose}
      onSave={save}
      canSave={!!finalName && yearOk}
      deleteLabel="Delete vehicle"
      onDelete={
        v
          ? async () => {
              const ok = await dialog.confirm({
                title: 'Delete ' + v.name + '?',
                message: 'This also deletes its expiry dates, service history, odometer readings and reminders.',
                confirmText: 'Delete',
                destructive: true,
              });
              if (!ok) return;
              store.deleteVehicle(v.id);
              onClose();
              onDeleted?.();
            }
          : undefined
      }
    >
      <label>
        VIN
        <div className="row">
          <input value={vin} onChange={(e) => { setVin(e.target.value); setLookup(null); }} maxLength={32} autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoFocus={!v} />
          <button type="button" disabled={looking || !vin.trim()} onClick={() => void lookUpVin()}>
            {looking ? 'Looking up…' : 'Look up'}
          </button>
        </div>
      </label>
      <p className={'small ' + (lookup && !lookup.ok ? 'error' : 'muted')}>
        {lookup ? lookup.text : 'Optional. Look up fills in the year, make, model and trim. Your server asks NHTSA, the US vehicle safety agency, and sends it only the VIN.'}
      </p>
      <label>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={fallbackName || 'Work truck'} maxLength={200} />
      </label>
      <div className="form-grid">
        <label>
          Year
          <input value={year} onChange={(e) => setYear(e.target.value)} inputMode="numeric" maxLength={4} placeholder="2019" />
        </label>
        <label>
          Make
          <input value={make} onChange={(e) => setMake(e.target.value)} placeholder="Ford" maxLength={100} />
        </label>
        <label>
          Model
          <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="F-150" maxLength={100} />
        </label>
        <label>
          Trim
          <input value={trim} onChange={(e) => setTrim(e.target.value)} placeholder="XLT" maxLength={100} />
        </label>
        <label>
          Plate
          <input value={plate} onChange={(e) => setPlate(e.target.value)} maxLength={32} autoCapitalize="characters" />
        </label>
        <label>
          State or region
          <input value={plateRegion} onChange={(e) => setPlateRegion(e.target.value)} maxLength={60} />
        </label>
        <label>
          Colour
          <input value={color} onChange={(e) => setColor(e.target.value)} maxLength={60} />
        </label>
        <label>
          Odometer in
          <select value={unit} onChange={(e) => setUnit(e.target.value as OdometerUnit)}>
            {ODOMETER_UNITS.map((u) => (
              <option key={u} value={u}>
                {u === 'mi' ? 'Miles' : 'Kilometres'}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!yearOk && <p className="error small">Enter a four-digit year.</p>}
      <label>
        Notes
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={10000} />
      </label>
    </FormModal>
  );
}

// ---- expiry dates -----------------------------------------------------------

export function ComplianceForm({ vehicleId, kind, id, onClose }: { vehicleId: string; kind: ComplianceKind; id?: string; onClose: () => void }) {
  const store = useStore();
  const prefs = usePrefs();
  const dialog = useDialog();
  const today = store.today();
  const existing = id ? store.get('complianceItems', id) : undefined;
  const [renewing, setRenewing] = useState(false);
  const [label, setLabel] = useState(existing?.label ?? '');
  const [expiresOn, setExpiresOn] = useState(existing?.expiresOn ?? addMonths(today, 12));
  const [provider, setProvider] = useState(existing?.provider ?? '');
  const [reference, setReference] = useState(existing?.reference ?? '');
  const [cost, setCost] = useState(moneyText(existing?.costCents ?? null));
  const [notes, setNotes] = useState(existing?.notes ?? '');

  const name = kindName(kind, label);
  const canSave = /^\d{4}-\d{2}-\d{2}$/.test(expiresOn) && (kind !== 'other' || !!label.trim());
  const currency = existing?.currency ?? prefs.currency;

  // Renewing starts from the old item's details with a date one year on.
  const startRenewal = () => {
    setRenewing(true);
    setExpiresOn(addMonths(existing!.expiresOn > today ? existing!.expiresOn : today, 12));
    setCost('');
    setNotes('');
  };

  const save = () => {
    const costCents = parseMoney(cost);
    const data = {
      label: kind === 'other' ? label.trim() : null, expiresOn, provider: orNull(provider), reference: orNull(reference),
      costCents, currency: costCents != null ? currency : null, notes: orNull(notes),
    };
    if (existing && renewing) store.renewCompliance(existing.id, data);
    else if (existing) store.update('complianceItems', existing.id, data);
    else store.insert('complianceItems', { vehicleId, kind, issuedOn: null, renewedFromId: null, supersededAt: null, ...data });
    onClose();
  };

  const history = existing ? store.complianceHistory(vehicleId).filter((i) => i.kind === kind && i.label === existing.label && i.id !== existing.id) : [];

  return (
    <FormModal
      title={renewing ? 'Renew ' + name.toLowerCase() : existing ? name : kind === 'other' ? 'Track something else' : 'Add ' + name.toLowerCase()}
      onClose={onClose}
      onSave={save}
      canSave={canSave}
      onDelete={
        existing && !renewing
          ? async () => {
              if (!(await dialog.confirm({ title: 'Delete ' + name.toLowerCase() + '?', message: 'The expiry date and its details are removed.', confirmText: 'Delete', destructive: true }))) return;
              store.remove('complianceItems', existing.id);
              onClose();
            }
          : undefined
      }
    >
      {existing && !renewing && (
        <button type="button" className="soft block" onClick={startRenewal}>
          I renewed it
        </button>
      )}
      {renewing && <p className="muted">The old dates stay in the history. Enter the new expiry date.</p>}
      {kind === 'other' && (
        <label>
          What is it?
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Parking permit, emissions test…" maxLength={200} disabled={renewing} autoFocus={!existing} />
        </label>
      )}
      <label>
        Expires on
        <input type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} required />
      </label>
      <div className="form-grid">
        <label>
          {kind === 'insurance' ? 'Insurer' : kind === 'inspection' ? 'Inspection station' : 'Issued by'}
          <input value={provider} onChange={(e) => setProvider(e.target.value)} maxLength={200} />
        </label>
        <label>
          {kind === 'insurance' ? 'Policy number' : 'Reference number'}
          <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={200} autoCorrect="off" spellCheck={false} />
        </label>
        <label>
          Cost ({currency})
          <input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" placeholder="0.00" />
        </label>
      </div>
      <label>
        Notes
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={10000} />
      </label>
      {history.length > 0 && !renewing && (
        <>
          <p className="eyebrow">Earlier</p>
          <ul className="plain muted small">
            {history.map((h) => (
              <li key={h.id}>
                Until {formatDay(h.expiresOn)}
                {h.provider ? ' · ' + h.provider : ''}
              </li>
            ))}
          </ul>
        </>
      )}
    </FormModal>
  );
}

// ---- service records --------------------------------------------------------

export const CATEGORY_LABELS: Record<MaintenanceCategory, string> = {
  oil_change: 'Oil change', tires: 'Tires', brakes: 'Brakes', battery: 'Battery', fluids: 'Fluids', filters: 'Filters',
  inspection: 'Inspection', repair: 'Repair', bodywork: 'Bodywork', other: 'Other',
};

export function MaintenanceForm({ vehicleId, id, onClose }: { vehicleId: string; id?: string; onClose: () => void }) {
  const store = useStore();
  const prefs = usePrefs();
  const dialog = useDialog();
  const r = id ? store.get('maintenanceRecords', id) : undefined;
  const unit = store.get('vehicles', vehicleId)?.odometerUnit ?? 'mi';
  const [category, setCategory] = useState<MaintenanceCategory>(r?.category ?? 'oil_change');
  const [title, setTitle] = useState(r?.title ?? '');
  const [performedOn, setPerformedOn] = useState(r?.performedOn ?? store.today());
  const [odometer, setOdometer] = useState(r?.odometer != null ? String(r.odometer) : '');
  const [cost, setCost] = useState(moneyText(r?.costCents ?? null));
  const [shop, setShop] = useState(r?.shop ?? '');
  const [notes, setNotes] = useState(r?.notes ?? '');
  const currency = r?.currency ?? prefs.currency;

  const save = () => {
    const costCents = parseMoney(cost);
    const data = {
      title: title.trim() || CATEGORY_LABELS[category], category, performedOn, odometer: parseWhole(odometer),
      costCents, currency: costCents != null ? currency : null, shop: orNull(shop), notes: orNull(notes),
    };
    if (r) store.update('maintenanceRecords', r.id, data);
    else store.insert('maintenanceRecords', { vehicleId, ...data });
    onClose();
  };

  return (
    <FormModal
      title={r ? 'Service record' : 'New service record'}
      onClose={onClose}
      onSave={save}
      canSave={/^\d{4}-\d{2}-\d{2}$/.test(performedOn)}
      onDelete={
        r
          ? async () => {
              if (!(await dialog.confirm({ title: 'Delete this record?', message: 'It is removed from the service history.', confirmText: 'Delete', destructive: true }))) return;
              store.remove('maintenanceRecords', r.id);
              onClose();
            }
          : undefined
      }
    >
      <div className="form-grid">
        <label>
          Type
          <select value={category} onChange={(e) => setCategory(e.target.value as MaintenanceCategory)}>
            {MAINTENANCE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Date
          <input type="date" value={performedOn} onChange={(e) => setPerformedOn(e.target.value)} required />
        </label>
      </div>
      <label>
        What was done
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={CATEGORY_LABELS[category]} maxLength={200} />
      </label>
      <div className="form-grid">
        <label>
          Odometer ({unit})
          <input value={odometer} onChange={(e) => setOdometer(e.target.value)} inputMode="numeric" />
        </label>
        <label>
          Cost ({currency})
          <input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" placeholder="0.00" />
        </label>
      </div>
      <label>
        Shop
        <input value={shop} onChange={(e) => setShop(e.target.value)} maxLength={200} />
      </label>
      <label>
        Notes
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={10000} />
      </label>
    </FormModal>
  );
}

// ---- odometer ---------------------------------------------------------------

export function OdometerForm({ vehicleId, onClose }: { vehicleId: string; onClose: () => void }) {
  const store = useStore();
  const unit = store.get('vehicles', vehicleId)?.odometerUnit ?? 'mi';
  const current = store.odometer(vehicleId);
  const [value, setValue] = useState('');
  const [readOn, setReadOn] = useState(store.today());
  const n = parseWhole(value);
  const readings = store.all('odometerReadings').filter((r) => r.vehicleId === vehicleId).sort((a, b) => (a.readOn < b.readOn ? 1 : -1));

  return (
    <FormModal
      title="Odometer"
      onClose={onClose}
      canSave={n != null && /^\d{4}-\d{2}-\d{2}$/.test(readOn)}
      onSave={() => {
        store.insert('odometerReadings', { vehicleId, value: n!, readOn, note: null });
        onClose();
      }}
    >
      <div className="form-grid">
        <label>
          Reading ({unit})
          <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="numeric" autoFocus />
        </label>
        <label>
          Date
          <input type="date" value={readOn} onChange={(e) => setReadOn(e.target.value)} required />
        </label>
      </div>
      {current != null && (
        <p className="muted small">
          Highest so far: {formatNumber(current)} {unit}
          {n != null && n < current ? '. This reading is lower; it will be saved, but the highest one is still used for reminders.' : ''}
        </p>
      )}
      {readings.length > 0 && (
        <>
          <p className="eyebrow">Earlier readings</p>
          <ul className="plain">
            {readings.slice(0, 20).map((r) => (
              <li key={r.id} className="row between">
                <span>
                  {formatNumber(r.value)} {unit} · {formatDay(r.readOn)}
                </span>
                <button type="button" className="ghost small" onClick={() => store.remove('odometerReadings', r.id)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </FormModal>
  );
}

// ---- reminders --------------------------------------------------------------

const REPEAT_OPTIONS = [
  { value: '0', label: 'Once' },
  { value: '3', label: 'Every 3 months' },
  { value: '6', label: 'Every 6 months' },
  { value: '12', label: 'Every year' },
];

export function ReminderForm({ vehicleId, id, onClose }: { vehicleId: string; id?: string; onClose: () => void }) {
  const store = useStore();
  const dialog = useDialog();
  const r = id ? store.get('reminders', id) : undefined;
  const unit = store.get('vehicles', vehicleId)?.odometerUnit ?? 'mi';
  const [title, setTitle] = useState(r?.title ?? '');
  const [dueOn, setDueOn] = useState(r ? (r.dueOn ?? '') : addMonths(store.today(), 6));
  const [dueOdometer, setDueOdometer] = useState(r?.dueOdometer != null ? String(r.dueOdometer) : '');
  const [repeat, setRepeat] = useState(r?.repeatMonths != null ? String(r.repeatMonths) : '0');
  const [repeatDistance, setRepeatDistance] = useState(r?.repeatDistance != null ? String(r.repeatDistance) : '');
  const [notes, setNotes] = useState(r?.notes ?? '');
  // A repeat set elsewhere (say 24 months) stays selectable.
  const options = REPEAT_OPTIONS.some((o) => o.value === repeat) ? REPEAT_OPTIONS : [...REPEAT_OPTIONS, { value: repeat, label: 'Every ' + repeat + ' months' }];

  const save = () => {
    const data = {
      title: title.trim(), dueOn: dueOn || null, dueOdometer: parseWhole(dueOdometer), repeatMonths: repeat === '0' ? null : Number(repeat),
      repeatDistance: parseWhole(repeatDistance) || null, notes: orNull(notes),
    };
    if (r) store.update('reminders', r.id, data);
    else store.insert('reminders', { vehicleId, completedOn: null, ...data });
    onClose();
  };

  return (
    <FormModal
      title={r ? 'Reminder' : 'New reminder'}
      onClose={onClose}
      onSave={save}
      canSave={!!title.trim() && (!!dueOn || parseWhole(dueOdometer) != null)}
      onDelete={
        r
          ? async () => {
              if (!(await dialog.confirm({ title: 'Delete this reminder?', message: 'It will not come up again.', confirmText: 'Delete', destructive: true }))) return;
              store.remove('reminders', r.id);
              onClose();
            }
          : undefined
      }
    >
      <label>
        Remind me to
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Change the oil" maxLength={200} autoFocus={!r} />
      </label>
      <div className="form-grid">
        <label>
          Due on
          <input type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
        </label>
        <label>
          Or at ({unit})
          <input value={dueOdometer} onChange={(e) => setDueOdometer(e.target.value)} inputMode="numeric" />
        </label>
      </div>
      <p className="muted small">Give a date, an odometer reading, or both. Whichever comes first counts.</p>
      <div className="form-grid">
        <label>
          Repeat
          <select value={repeat} onChange={(e) => setRepeat(e.target.value)}>
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Repeat every ({unit})
          <input value={repeatDistance} onChange={(e) => setRepeatDistance(e.target.value)} inputMode="numeric" placeholder="5000" />
        </label>
      </div>
      <label>
        Notes
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={10000} />
      </label>
    </FormModal>
  );
}

// ---- documents --------------------------------------------------------------

export function DocumentForm({ vehicleId, onClose }: { vehicleId: string; onClose: () => void }) {
  const store = useStore();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  // The name suggested from the file; replaced when another file is chosen, unless it was edited.
  const [suggested, setSuggested] = useState('');
  const [itemId, setItemId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Documents can hang off the expiry item they prove, e.g. the insurance card.
  const items = store.badges(vehicleId).filter((b) => b.item);

  const save = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const bytes = await readBytes(file);
      const problem = fileProblem(bytes, 'document');
      if (problem) throw new Error(problem);
      const mimeType = sniffMime(bytes)!;
      const id = randomId();
      await uploadFile(id, bytes);
      rememberFile(id, bytes, mimeType);
      store.insert('attachments', {
        id, vehicleId, kind: 'document', title: title.trim() || file.name.replace(/\.[^.]+$/, '') || 'Document', complianceItemId: itemId || null,
        fileName: file.name.slice(0, 255), mimeType, size: bytes.length, width: null, height: null, cropLeft: null, cropTop: null, cropWidth: null, cropHeight: null,
      });
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <FormModal title="Add a document" onClose={onClose} onSave={() => void save()} canSave={!!file && !busy}>
      <label>
        File
        <input
          type="file"
          accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            setFile(f);
            setError(null);
            const name = f ? f.name.replace(/\.[^.]+$/, '') : '';
            if (!title.trim() || title === suggested) setTitle(name);
            setSuggested(name);
          }}
        />
      </label>
      <p className="muted small">PDF, JPEG or PNG, up to 15 MB. For example a registration card, insurance card or inspection report.</p>
      <label>
        Name
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Insurance card" maxLength={200} />
      </label>
      {items.length > 0 && (
        <label>
          Belongs to
          <select value={itemId} onChange={(e) => setItemId(e.target.value)}>
            <option value="">The vehicle in general</option>
            {items.map((b) => (
              <option key={b.item!.id} value={b.item!.id}>
                {kindName(b.kind, b.label)} (until {formatDay(b.item!.expiresOn)})
              </option>
            ))}
          </select>
        </label>
      )}
      {busy && <p className="muted">Uploading…</p>}
      {error && <p className="error">{error}</p>}
    </FormModal>
  );
}
