import { useState } from 'react';
import { expirySummary, kindName, worstStatus } from '@open-autolog/shared';
import { navigate } from '../router';
import { useStore } from '../state';
import { CroppedPhoto } from '../crop';
import { VehicleForm } from '../forms';
import { Icon } from '../icons';
import { StatusPill, describeDays, vehicleSubtitle } from '../ui';

export function GaragePage() {
  const store = useStore();
  const [adding, setAdding] = useState(false);
  const vehicles = store.vehicles();
  const summary = expirySummary(store.all('complianceItems'), vehicles.map((v) => v.id), store.today());

  return (
    <div className="page wide">
      <div className="section-head">
        <h1>Vehicles</h1>
        {vehicles.length > 0 && (
          <button className="primary" onClick={() => setAdding(true)}>
            Add a vehicle
          </button>
        )}
      </div>

      {vehicles.length === 0 ? (
        <div className="card empty">
          <Icon name="car" size={56} />
          <h2>Add your first vehicle</h2>
          <p className="muted">Then add when its registration, inspection and insurance run out, and see at a glance what needs renewing.</p>
          <button className="primary" onClick={() => setAdding(true)}>
            Add a vehicle
          </button>
        </div>
      ) : (
        <>
          <div className="tiles">
            <Tile label="Expired" value={summary.expired} tone={summary.expired > 0 ? 'expired' : ''} />
            <Tile label="Within 30 days" value={summary.within30} tone={summary.within30 > 0 ? 'soon' : ''} />
            <Tile label="Within 60 days" value={summary.within60} tone="" />
            <Tile label="Within 90 days" value={summary.within90} tone="" />
          </div>
          <div className="grid vehicle-grid">
            {vehicles.map((v) => {
              const badges = store.badges(v.id);
              const sub = [vehicleSubtitle(v), v.plate].filter(Boolean).join(' · ');
              const photo = store.photo(v.id);
              return (
                <button key={v.id} className="card vehicle-card" onClick={() => navigate('vehicles/' + v.id)}>
                  {photo && <CroppedPhoto photo={photo} className="card-photo" />}
                  <span className={'vehicle-head ' + worstStatus(badges)}>
                    <Icon name="car" size={30} />
                    <span className="grow">
                      <strong>{v.name}</strong>
                      {sub && <span className="muted small">{sub}</span>}
                    </span>
                  </span>
                  {badges.map((b) => (
                    <span key={b.kind + (b.label ?? '')} className="status-row">
                      <span>{kindName(b.kind, b.label)}</span>
                      <StatusPill status={b.status} text={describeDays(b.status, b.daysLeft)} />
                    </span>
                  ))}
                </button>
              );
            })}
          </div>
        </>
      )}
      {adding && <VehicleForm onClose={() => setAdding(false)} onSaved={(id) => navigate('vehicles/' + id)} />}
    </div>
  );
}

function Tile({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className={'tile ' + tone}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}
