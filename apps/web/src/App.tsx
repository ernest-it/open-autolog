import { useEffect, useState } from 'react';
import { navigate, useRoute } from './router';
import { initStore, loadAuth, saveAuth, useStore, type Auth } from './state';
import { Login } from './pages/Login';
import { GaragePage } from './pages/Garage';
import { VehiclePage } from './pages/Vehicle';
import { UpcomingPage } from './pages/Upcoming';
import { SettingsPage } from './pages/Settings';
import { Icon, type IconName } from './icons';

const TABS: [string, string, IconName][] = [
  ['vehicles', 'Vehicles', 'car'],
  ['upcoming', 'Upcoming', 'calendar'],
  ['settings', 'Settings', 'settings'],
];

export function App() {
  const [auth, setAuth] = useState<Auth | null>(loadAuth);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!auth) return;
    setReady(false);
    void initStore(auth).then(() => setReady(true));
  }, [auth]);

  if (!auth)
    return (
      <Login
        onLogin={(a) => {
          saveAuth(a);
          setAuth(a);
          navigate('vehicles');
        }}
      />
    );
  if (!ready) return <div className="page muted">Loading…</div>;
  return (
    <Shell
      auth={auth}
      onLogout={() => {
        saveAuth(null);
        setAuth(null);
      }}
    />
  );
}

function Shell({ auth, onLogout }: { auth: Auth; onLogout: () => void }) {
  const store = useStore();
  const [section = 'vehicles', id] = useRoute();
  return (
    <div className="app">
      <nav className="tabs-nav">
        <span className="brand">Open Autolog</span>
        {TABS.map(([key, name, icon]) => (
          <a key={key} href={'#/' + key} className={section === key ? 'on' : ''}>
            <span className="icon">
              <Icon name={icon} size={20} />
            </span>
            <span className="tab-name">{name}</span>
          </a>
        ))}
        <span className={'sync-state ' + (store.lastSyncError ? 'error' : '')} title={store.lastSyncError ?? 'Synced'}>
          {store.lastSyncError ? 'offline' : store.pendingCount() ? 'syncing…' : 'synced'}
        </span>
      </nav>
      <main>
        {section === 'vehicles' && (id ? <VehiclePage key={id} id={id} /> : <GaragePage />)}
        {section === 'upcoming' && <UpcomingPage />}
        {section === 'settings' && <SettingsPage username={auth.username} onLogout={onLogout} />}
      </main>
    </div>
  );
}
