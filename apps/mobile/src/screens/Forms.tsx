import { useState, type ReactNode } from 'react';
import { Alert, KeyboardAvoidingView, View } from 'react-native';
import { formatBytes, MAINTENANCE_CATEGORIES, ODOMETER_UNITS, VinLookupError, addMonths, decodeVin, kindName, normalizeVin, type ComplianceKind, type MaintenanceCategory, type OdometerUnit } from '@open-autolog/shared';
import { useNav } from '../nav';
import { pickFile, type PickedFile } from '../files';
import { allowNotices } from '../notify';
import { usePrefs, useStore } from '../state';
import { Button, Chips, DateField, Field, Header, Input, Screen, T, formatDay, parseMoney, parseWhole } from '../ui';

const orNull = (s: string) => (s.trim() ? s.trim() : null);
const moneyText = (cents: number | null) => (cents == null ? '' : (cents / 100).toFixed(2));

function FormScreen({ title, children, onSave, canSave, onDelete, deleteLabel }: { title: string; children: ReactNode; onSave: () => void; canSave: boolean; onDelete?: () => void; deleteLabel?: string }) {
  const nav = useNav();
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Header title={title} onBack={nav.pop} />
      <Screen>
        {children}
        <Button title="Save" variant="primary" icon="checkmark" disabled={!canSave} onPress={onSave} style={{ marginTop: 8 }} />
        {onDelete ? <Button title={deleteLabel ?? 'Delete'} variant="danger" icon="trash-outline" onPress={onDelete} /> : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}

function confirmDelete(what: string, detail: string, run: () => void) {
  Alert.alert(`Delete ${what}?`, detail, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: run },
  ]);
}

const UNIT_OPTIONS = ODOMETER_UNITS.map((u) => ({ value: u, label: u === 'mi' ? 'Miles' : 'Kilometres' }));

export function VehicleForm({ id }: { id?: string }) {
  const nav = useNav();
  const store = useStore();
  const prefs = usePrefs();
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
      const d = await decodeVin(vin);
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
      setLookup({ ok: !d.warning, text: [[title, ...d.extras].join(' · '), d.warning].filter(Boolean).join('\n') });
      if (differs) {
        Alert.alert('Replace what you typed?', `NHTSA says this VIN is a ${title}.`, [
          { text: 'Keep mine', style: 'cancel' },
          { text: 'Replace', onPress: () => fill(true) },
        ]);
      }
    } catch (e) {
      setLookup({ ok: false, text: e instanceof VinLookupError ? e.message : 'The lookup failed. Try again.' });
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
    if (v) {
      store.update('vehicles', v.id, data);
      nav.pop();
    } else {
      const created = store.addVehicle(data);
      nav.replace({ name: 'vehicle', id: created.id });
    }
  };

  return (
    <FormScreen
      title={v ? 'Edit vehicle' : 'New vehicle'}
      canSave={!!finalName && yearOk}
      onSave={save}
      deleteLabel="Delete vehicle"
      onDelete={
        v
          ? () =>
              confirmDelete(v.name, 'This also deletes its expiry dates, service history, odometer readings and reminders.', () => {
                store.deleteVehicle(v.id);
                nav.pop();
                nav.pop();
              })
          : undefined
      }
    >
      <Field label="VIN" hint="Optional. Look up fills in the year, make, model and trim below. It sends only the VIN to NHTSA, the US vehicle safety agency.">
        <Input value={vin} onChangeText={(t) => { setVin(t); setLookup(null); }} autoCapitalize="characters" autoCorrect={false} maxLength={32} />
      </Field>
      <Button title={looking ? 'Looking up…' : 'Look up VIN'} icon="search" disabled={looking || !vin.trim()} onPress={lookUpVin} />
      {lookup ? <T small muted={lookup.ok}>{lookup.text}</T> : null}
      <Field label="Name" hint="What you call it, e.g. Work truck. Leave empty to use the make and model.">
        <Input value={name} onChangeText={setName} placeholder={fallbackName || 'Work truck'} maxLength={200} />
      </Field>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ width: 96 }}>
          <Field label="Year">
            <Input value={year} onChangeText={setYear} keyboardType="number-pad" maxLength={4} placeholder="2019" />
          </Field>
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Make">
            <Input value={make} onChangeText={setMake} placeholder="Ford" maxLength={100} />
          </Field>
        </View>
      </View>
      {!yearOk ? <T small muted>Enter a four-digit year.</T> : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Field label="Model">
            <Input value={model} onChangeText={setModel} placeholder="F-150" maxLength={100} />
          </Field>
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Trim">
            <Input value={trim} onChangeText={setTrim} placeholder="XLT" maxLength={100} />
          </Field>
        </View>
      </View>
      <Field label="Colour">
        <Input value={color} onChangeText={setColor} maxLength={60} />
      </Field>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Field label="Plate">
            <Input value={plate} onChangeText={setPlate} autoCapitalize="characters" maxLength={32} />
          </Field>
        </View>
        <View style={{ flex: 1 }}>
          <Field label="State or region">
            <Input value={plateRegion} onChangeText={setPlateRegion} maxLength={60} />
          </Field>
        </View>
      </View>
      <Field label="Odometer in">
        <Chips value={unit} options={UNIT_OPTIONS} onChange={setUnit} />
      </Field>
      <Field label="Notes">
        <Input value={notes} onChangeText={setNotes} multiline maxLength={10000} />
      </Field>
    </FormScreen>
  );
}

export function ComplianceForm({ vehicleId, kind, id }: { vehicleId: string; kind: ComplianceKind; id?: string }) {
  const nav = useNav();
  const store = useStore();
  const prefs = usePrefs();
  const today = store.today();
  const existing = id ? store.get('complianceItems', id) : undefined;
  // Renewing starts from the old item's details with a date one year on.
  const [renewing, setRenewing] = useState(false);
  const [label, setLabel] = useState(existing?.label ?? '');
  const [expiresOn, setExpiresOn] = useState<string | null>(existing?.expiresOn ?? addMonths(today, 12));
  const [provider, setProvider] = useState(existing?.provider ?? '');
  const [reference, setReference] = useState(existing?.reference ?? '');
  const [cost, setCost] = useState(moneyText(existing?.costCents ?? null));
  const [notes, setNotes] = useState(existing?.notes ?? '');

  const name = kindName(kind, label);
  const canSave = !!expiresOn && (kind !== 'other' || !!label.trim());

  const startRenewal = () => {
    setRenewing(true);
    setExpiresOn(addMonths(existing!.expiresOn > today ? existing!.expiresOn : today, 12));
    setCost('');
    setNotes('');
  };

  const save = () => {
    const costCents = parseMoney(cost);
    const data = {
      label: kind === 'other' ? label.trim() : null, expiresOn: expiresOn!, provider: orNull(provider), reference: orNull(reference),
      costCents, currency: costCents != null ? (existing?.currency ?? prefs.currency) : null, notes: orNull(notes),
    };
    if (existing && renewing) store.renewCompliance(existing.id, data);
    else if (existing) store.update('complianceItems', existing.id, data);
    else store.insert('complianceItems', { vehicleId, kind, issuedOn: null, renewedFromId: null, supersededAt: null, ...data });
    // The first expiry date is the moment reminders start to matter, so ask then.
    if (prefs.notifications) void allowNotices();
    nav.pop();
  };

  const history = existing ? store.complianceHistory(vehicleId).filter((i) => i.kind === kind && i.label === existing.label && i.id !== existing.id) : [];

  return (
    <FormScreen
      title={renewing ? `Renew ${name.toLowerCase()}` : existing ? name : kind === 'other' ? 'Track something else' : `Add ${name.toLowerCase()}`}
      canSave={canSave}
      onSave={save}
      onDelete={
        existing && !renewing
          ? () =>
              confirmDelete(name.toLowerCase(), 'The expiry date and its details are removed.', () => {
                store.remove('complianceItems', existing.id);
                nav.pop();
              })
          : undefined
      }
    >
      {existing && !renewing ? <Button title="I renewed it" icon="refresh" onPress={startRenewal} /> : null}
      {renewing ? <T muted>The old dates stay in the history. Enter the new expiry date.</T> : null}
      {kind === 'other' ? (
        <Field label="What is it?">
          <Input value={label} onChangeText={setLabel} placeholder="Parking permit, emissions test..." maxLength={200} editable={!renewing} />
        </Field>
      ) : null}
      <Field label="Expires on">
        <DateField value={expiresOn} onChange={setExpiresOn} today={today} />
      </Field>
      <Field label={kind === 'insurance' ? 'Insurer' : kind === 'inspection' ? 'Inspection station' : 'Issued by'}>
        <Input value={provider} onChangeText={setProvider} maxLength={200} />
      </Field>
      <Field label={kind === 'insurance' ? 'Policy number' : 'Reference number'}>
        <Input value={reference} onChangeText={setReference} autoCapitalize="characters" autoCorrect={false} maxLength={200} />
      </Field>
      <Field label={`Cost (${existing?.currency ?? prefs.currency})`}>
        <Input value={cost} onChangeText={setCost} keyboardType="decimal-pad" placeholder="0.00" />
      </Field>
      <Field label="Notes">
        <Input value={notes} onChangeText={setNotes} multiline maxLength={10000} />
      </Field>
      {history.length && !renewing ? (
        <View style={{ gap: 4 }}>
          <T small bold muted>
            Earlier
          </T>
          {history.map((h) => (
            <T key={h.id} small muted>
              Until {formatDay(h.expiresOn)}
              {h.provider ? ` · ${h.provider}` : ''}
            </T>
          ))}
        </View>
      ) : null}
    </FormScreen>
  );
}

const CATEGORY_LABELS: Record<MaintenanceCategory, string> = {
  oil_change: 'Oil change', tires: 'Tires', brakes: 'Brakes', battery: 'Battery', fluids: 'Fluids', filters: 'Filters',
  inspection: 'Inspection', repair: 'Repair', bodywork: 'Bodywork', other: 'Other',
};
const CATEGORY_OPTIONS = MAINTENANCE_CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c] }));

export function MaintenanceForm({ vehicleId, id }: { vehicleId: string; id?: string }) {
  const nav = useNav();
  const store = useStore();
  const prefs = usePrefs();
  const today = store.today();
  const r = id ? store.get('maintenanceRecords', id) : undefined;
  const unit = store.get('vehicles', vehicleId)?.odometerUnit ?? 'mi';
  const [category, setCategory] = useState<MaintenanceCategory>(r?.category ?? 'oil_change');
  const [title, setTitle] = useState(r?.title ?? '');
  const [performedOn, setPerformedOn] = useState<string | null>(r?.performedOn ?? today);
  const [odometer, setOdometer] = useState(r?.odometer != null ? String(r.odometer) : '');
  const [cost, setCost] = useState(moneyText(r?.costCents ?? null));
  const [shop, setShop] = useState(r?.shop ?? '');
  const [notes, setNotes] = useState(r?.notes ?? '');

  const save = () => {
    const costCents = parseMoney(cost);
    const data = {
      title: title.trim() || CATEGORY_LABELS[category], category, performedOn: performedOn!, odometer: parseWhole(odometer),
      costCents, currency: costCents != null ? (r?.currency ?? prefs.currency) : null, shop: orNull(shop), notes: orNull(notes),
    };
    if (r) store.update('maintenanceRecords', r.id, data);
    else store.insert('maintenanceRecords', { vehicleId, ...data });
    nav.pop();
  };

  return (
    <FormScreen
      title={r ? 'Service record' : 'New service record'}
      canSave={!!performedOn}
      onSave={save}
      onDelete={
        r
          ? () =>
              confirmDelete('this record', 'It is removed from the service history.', () => {
                store.remove('maintenanceRecords', r.id);
                nav.pop();
              })
          : undefined
      }
    >
      <Field label="Type">
        <Chips value={category} options={CATEGORY_OPTIONS} onChange={setCategory} />
      </Field>
      <Field label="What was done" hint="Leave empty to use the type.">
        <Input value={title} onChangeText={setTitle} placeholder={CATEGORY_LABELS[category]} maxLength={200} />
      </Field>
      <Field label="Date">
        <DateField value={performedOn} onChange={(d) => d && setPerformedOn(d)} today={today} />
      </Field>
      <Field label={`Odometer (${unit})`}>
        <Input value={odometer} onChangeText={setOdometer} keyboardType="number-pad" />
      </Field>
      <Field label={`Cost (${r?.currency ?? prefs.currency})`}>
        <Input value={cost} onChangeText={setCost} keyboardType="decimal-pad" placeholder="0.00" />
      </Field>
      <Field label="Shop">
        <Input value={shop} onChangeText={setShop} maxLength={200} />
      </Field>
      <Field label="Notes">
        <Input value={notes} onChangeText={setNotes} multiline maxLength={10000} />
      </Field>
    </FormScreen>
  );
}

export function OdometerForm({ vehicleId }: { vehicleId: string }) {
  const nav = useNav();
  const store = useStore();
  const today = store.today();
  const unit = store.get('vehicles', vehicleId)?.odometerUnit ?? 'mi';
  const current = store.odometer(vehicleId);
  const [value, setValue] = useState('');
  const [readOn, setReadOn] = useState<string | null>(today);
  const n = parseWhole(value);
  const readings = store.all('odometerReadings').filter((r) => r.vehicleId === vehicleId).sort((a, b) => (a.readOn < b.readOn ? 1 : -1));

  return (
    <FormScreen
      title="Odometer"
      canSave={n != null && !!readOn}
      onSave={() => {
        store.insert('odometerReadings', { vehicleId, value: n!, readOn: readOn!, note: null });
        nav.pop();
      }}
    >
      <Field label={`Reading (${unit})`} hint={current != null ? `Highest so far: ${current.toLocaleString()} ${unit}` : undefined}>
        <Input value={value} onChangeText={setValue} keyboardType="number-pad" autoFocus />
      </Field>
      {n != null && current != null && n < current ? <T small muted>This is lower than the highest reading. It will be saved, but the highest one is still used for reminders.</T> : null}
      <Field label="Date">
        <DateField value={readOn} onChange={(d) => d && setReadOn(d)} today={today} />
      </Field>
      {readings.length ? (
        <View style={{ gap: 6 }}>
          <T small bold muted>
            Earlier readings
          </T>
          {readings.slice(0, 20).map((r) => (
            <View key={r.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <T>
                {r.value.toLocaleString()} {unit} · {formatDay(r.readOn)}
              </T>
              <Button title="Remove" variant="ghost" onPress={() => store.remove('odometerReadings', r.id)} />
            </View>
          ))}
        </View>
      ) : null}
    </FormScreen>
  );
}

const REPEAT_OPTIONS = [
  { value: '0', label: 'Once' },
  { value: '3', label: '3 months' },
  { value: '6', label: '6 months' },
  { value: '12', label: 'Yearly' },
] as const;

export function ReminderForm({ vehicleId, id }: { vehicleId: string; id?: string }) {
  const nav = useNav();
  const store = useStore();
  const prefs = usePrefs();
  const today = store.today();
  const r = id ? store.get('reminders', id) : undefined;
  const unit = store.get('vehicles', vehicleId)?.odometerUnit ?? 'mi';
  const [title, setTitle] = useState(r?.title ?? '');
  const [dueOn, setDueOn] = useState<string | null>(r ? r.dueOn : addMonths(today, 6));
  const [dueOdometer, setDueOdometer] = useState(r?.dueOdometer != null ? String(r.dueOdometer) : '');
  const [repeat, setRepeat] = useState<(typeof REPEAT_OPTIONS)[number]['value']>(r?.repeatMonths != null && ['3', '6', '12'].includes(String(r.repeatMonths)) ? (String(r.repeatMonths) as '3' | '6' | '12') : '0');
  const [repeatDistance, setRepeatDistance] = useState(r?.repeatDistance != null ? String(r.repeatDistance) : '');
  const [notes, setNotes] = useState(r?.notes ?? '');

  const save = () => {
    const data = {
      title: title.trim(), dueOn, dueOdometer: parseWhole(dueOdometer), repeatMonths: repeat === '0' ? null : Number(repeat),
      repeatDistance: parseWhole(repeatDistance) || null, notes: orNull(notes),
    };
    if (r) store.update('reminders', r.id, data);
    else store.insert('reminders', { vehicleId, completedOn: null, ...data });
    if (prefs.notifications && dueOn) void allowNotices();
    nav.pop();
  };

  return (
    <FormScreen
      title={r ? 'Reminder' : 'New reminder'}
      canSave={!!title.trim() && (!!dueOn || parseWhole(dueOdometer) != null)}
      onSave={save}
      onDelete={
        r
          ? () =>
              confirmDelete('this reminder', 'It will not come up again.', () => {
                store.remove('reminders', r.id);
                nav.pop();
              })
          : undefined
      }
    >
      <Field label="Remind me to">
        <Input value={title} onChangeText={setTitle} placeholder="Change the oil" maxLength={200} />
      </Field>
      <Field label="Due on" hint="Give a date, an odometer reading, or both. Whichever comes first counts.">
        <DateField value={dueOn} onChange={setDueOn} optional today={today} />
      </Field>
      <Field label={`Or at (${unit})`}>
        <Input value={dueOdometer} onChangeText={setDueOdometer} keyboardType="number-pad" />
      </Field>
      <Field label="Repeat">
        <Chips value={repeat} options={REPEAT_OPTIONS} onChange={setRepeat} />
      </Field>
      <Field label={`Repeat every (${unit})`} hint="Optional. Used to set the next odometer target when you mark it done.">
        <Input value={repeatDistance} onChangeText={setRepeatDistance} keyboardType="number-pad" placeholder="5000" />
      </Field>
      <Field label="Notes">
        <Input value={notes} onChangeText={setNotes} multiline maxLength={10000} />
      </Field>
    </FormScreen>
  );
}

export function DocumentForm({ vehicleId }: { vehicleId: string }) {
  const nav = useNav();
  const store = useStore();
  const [file, setFile] = useState<PickedFile | null>(null);
  const [title, setTitle] = useState('');
  const [suggested, setSuggested] = useState('');
  const [itemId, setItemId] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Documents can hang off the expiry item they prove, e.g. the insurance card.
  const items = store.badges(vehicleId).filter((b) => b.item);

  const choose = async () => {
    setError(null);
    try {
      const picked = await pickFile('document');
      if (!picked) return;
      setFile(picked);
      const name = picked.fileName.replace(/\.[^.]+$/, '');
      if (!title.trim() || title === suggested) setTitle(name);
      setSuggested(name);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <FormScreen
      title="Add a document"
      canSave={!!file}
      onSave={() => {
        if (!file) return;
        store.insert('attachments', {
          id: file.id, vehicleId, kind: 'document', title: orNull(title) ?? 'Document', complianceItemId: itemId || null,
          fileName: file.fileName, mimeType: file.mimeType, size: file.size, width: null, height: null, cropLeft: null, cropTop: null, cropWidth: null, cropHeight: null,
        });
        nav.pop();
      }}
    >
      <Field label="File" hint="PDF, JPEG or PNG, up to 15 MB. For example a registration card, insurance card or inspection report.">
        <Button title={file ? 'Choose another file' : 'Choose a file'} icon="document-attach-outline" onPress={() => void choose()} />
      </Field>
      {file ? (
        <T small muted>
          {file.fileName} · {formatBytes(file.size)}
        </T>
      ) : null}
      {error ? <T style={{ color: '#C22F2F' }}>{error}</T> : null}
      <Field label="Name">
        <Input value={title} onChangeText={setTitle} placeholder="Insurance card" maxLength={200} />
      </Field>
      {items.length ? (
        <Field label="Belongs to">
          <Chips value={itemId} onChange={setItemId} options={[{ value: '', label: 'The vehicle' }, ...items.map((b) => ({ value: b.item!.id, label: kindName(b.kind, b.label) }))]} />
        </Field>
      ) : null}
    </FormScreen>
  );
}
