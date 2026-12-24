import { useEffect, useRef, useState } from 'react';
import { costTotals, fileProblem, formatBytes, kindName, randomId, reminderState, sniffMime, type Attachment, type ComplianceKind, type Reminder, type ReminderState, type Status } from '@open-autolog/shared';
import { CropScreen, CroppedPhoto } from '../crop';
import { useDialog } from '../dialog';
import { downloadAttachment, imageSize, readBytes, rememberFile, uploadFile, useFileUrl, viewPdf } from '../files';
import { navigate } from '../router';
import { useStore } from '../state';
import { ComplianceForm, DocumentForm, MaintenanceForm, OdometerForm, ReminderForm, VehicleForm } from '../forms';
import { Icon } from '../icons';
import { StatusPill, describeDays, formatDay, formatMoney, formatNumber, vehicleSubtitle, Modal } from '../ui';

type Open =
  | { t: 'vehicle' }
  | { t: 'compliance'; kind: ComplianceKind; id?: string }
  | { t: 'maintenance'; id?: string }
  | { t: 'odometer' }
  | { t: 'document' }
  | { t: 'crop' }
  | { t: 'view'; id: string }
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
  const dialog = useDialog();
  const photoInput = useRef<HTMLInputElement>(null);
  const [photoBusy, setPhotoBusy] = useState(false);

  async function addPhoto(file: File) {
    setPhotoBusy(true);
    try {
      const bytes = await readBytes(file);
      const problem = fileProblem(bytes, 'photo');
      if (problem) throw new Error(problem);
      const mimeType = sniffMime(bytes)!;
      const size = await imageSize(bytes, mimeType);
      const fileId = randomId();
      await uploadFile(fileId, bytes);
      rememberFile(fileId, bytes, mimeType);
      store.setPhoto(id, { id: fileId, fileName: file.name.slice(0, 255), mimeType, size: bytes.length, ...size });
      // Straight to choosing what the card shows.
      setOpen({ t: 'crop' });
    } catch (e) {
      await dialog.alert('Could not add the photo', (e as Error).message);
    } finally {
      setPhotoBusy(false);
    }
  }

  /** Images open here in the page; PDFs open in a new tab with the browser's own viewer. */
  async function view(a: Attachment) {
    if (a.mimeType !== 'application/pdf') return setOpen({ t: 'view', id: a.id });
    try {
      if (!(await viewPdf(a))) await dialog.alert('The browser blocked the new tab', 'Allow pop-ups for this site to view PDFs here, or use Download.');
    } catch (e) {
      await dialog.alert('Could not open the document', (e as Error).message);
    }
  }

  async function download(a: Attachment) {
    try {
      await downloadAttachment(a);
    } catch (e) {
      await dialog.alert('Could not download', (e as Error).message);
    }
  }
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
  const photo = store.photo(id);
  const documents = store.documents(id);
  const itemName = (itemId: string | null) => {
    const b = itemId ? badges.find((x) => x.item?.id === itemId) : undefined;
    return b ? kindName(b.kind, b.label) : null;
  };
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

      <div className="photo-block">
        {photo && <CroppedPhoto photo={photo} />}
        <div className="row">
          <input
            ref={photoInput}
            type="file"
            accept="image/jpeg,image/png,.jpg,.jpeg,.png"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void addPhoto(f);
            }}
          />
          {photo && (
            <button className="small" onClick={() => setOpen({ t: 'crop' })}>
              Crop
            </button>
          )}
          <button className={photo ? 'ghost small' : 'small'} disabled={photoBusy} onClick={() => photoInput.current?.click()}>
            {photoBusy ? 'Uploading…' : photo ? 'Replace photo' : 'Add a photo'}
          </button>
          {photo && (
            <button
              className="ghost small danger"
              onClick={async () => {
                if (await dialog.confirm({ title: 'Remove the photo?', confirmText: 'Remove', destructive: true })) store.remove('attachments', photo.id);
              }}
            >
              Remove
            </button>
          )}
        </div>
      </div>

      <div className="columns">
        <div>
          <div className="section-head">
            <h2>Must not expire</h2>
            <button className="ghost small" onClick={() => setOpen({ t: 'compliance', kind: 'other' })}>
              Track something else
            </button>
          </div>
          <ul className="list">
            {badges.map((b) => {
              const proof = b.item ? store.documentsFor(b.item)[0] : undefined;
              return (
                <li key={b.kind + (b.label ?? '')} className="row nowrap">
                  <button className="list-btn" onClick={() => setOpen({ t: 'compliance', kind: b.kind, id: b.item?.id })}>
                    <span>
                      <strong>{kindName(b.kind, b.label)}</strong>
                      <br />
                      <span className="muted small">{b.item ? 'Until ' + formatDay(b.item.expiresOn) : 'Add the expiry date'}</span>
                    </span>
                    <StatusPill status={b.status} text={describeDays(b.status, b.daysLeft)} />
                  </button>
                  {proof && (
                    <button className="soft small view-btn" title={proof.title || proof.fileName} aria-label={'View ' + (proof.title || proof.fileName)} onClick={() => void view(proof)}>
                      View
                    </button>
                  )}
                </li>
              );
            })}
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

          <div className="section-head">
            <h2>Documents</h2>
            <button className="ghost small" onClick={() => setOpen({ t: 'document' })}>
              Add a document
            </button>
          </div>
          {documents.length ? (
            <ul className="list">
              {documents.map((d) => (
                <li key={d.id} className="row nowrap pad">
                  <span className="grow">
                    <strong>{d.title || d.fileName}</strong>
                    <span className="muted small">
                      {[itemName(d.complianceItemId), d.mimeType === 'application/pdf' ? 'PDF' : 'Image', formatBytes(d.size)].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <button className="soft small" aria-label={'View ' + (d.title || d.fileName)} onClick={() => void view(d)}>
                    View
                  </button>
                  <button className="ghost small" onClick={() => void download(d)}>
                    Download
                  </button>
                  <button
                    className="ghost small danger"
                    aria-label={'Delete ' + (d.title || d.fileName)}
                    onClick={async () => {
                      if (await dialog.confirm({ title: 'Delete ' + (d.title || d.fileName) + '?', message: 'The file is removed from the server and every device.', confirmText: 'Delete', destructive: true }))
                        store.remove('attachments', d.id);
                    }}
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Keep the registration card, insurance card or inspection report here.</p>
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
      {open?.t === 'document' && <DocumentForm vehicleId={id} onClose={close} />}
      {open?.t === 'view' && store.get('attachments', open.id) && <ImageViewer doc={store.get('attachments', open.id)!} onClose={close} onDownload={download} />}
      {open?.t === 'crop' && photo && (
        <CropScreen
          photo={photo}
          onCancel={close}
          onDone={(crop) => {
            store.setCrop(photo.id, crop);
            close();
          }}
        />
      )}
      {open?.t === 'reminder' && <ReminderForm vehicleId={id} id={open.id} onClose={close} />}
    </div>
  );
}

function ImageViewer({ doc, onClose, onDownload }: { doc: Attachment; onClose: () => void; onDownload: (a: Attachment) => Promise<void> }) {
  const url = useFileUrl(doc.id);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), 4000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Modal title={doc.title || doc.fileName} onClose={onClose}>
      <div className="viewer">{url ? <img src={url} alt={doc.title || doc.fileName} /> : <p className="muted">{waited ? 'This file has not reached the server yet. Open the device it was added on so it can upload.' : 'Loading…'}</p>}</div>
      <div className="row modal-actions">
        <button onClick={() => void onDownload(doc)}>Download</button>
        <button className="primary" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}
