import { useEffect, useState } from 'react';
import { ODOMETER_UNITS, parseBackup } from '@open-autolog/shared';
import { api, loadAuth, usePrefs, useStore, type Prefs } from '../state';
import { useDialog } from '../dialog';
import { AppearanceSection } from '../Appearance';

interface SessionInfo {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number;
  current: boolean;
}

export function SettingsPage({ username, onLogout }: { username: string; onLogout: () => void }) {
  const store = useStore();
  const dialog = useDialog();
  const prefs = usePrefs();
  const setPref = (patch: Partial<Prefs>) => store.setSetting('prefs', { ...prefs, ...patch });
  const [currency, setCurrency] = useState(prefs.currency);
  const [msg, setMsg] = useState<string | null>(null);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [again, setAgain] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function changePassword() {
    setPwMsg(null);
    if (newPassword !== again) return setPwMsg({ ok: false, text: 'The two new passwords are not the same.' });
    try {
      await api('/api/v1/auth/password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
      setCurrentPassword('');
      setNewPassword('');
      setAgain('');
      setPwMsg({ ok: true, text: 'Password changed. Every other device was signed out.' });
      void loadSessions();
    } catch (e) {
      const m = (e as Error).message;
      setPwMsg({ ok: false, text: m === 'validation' ? 'The new password needs at least 8 characters.' : m === 'current password is wrong' ? 'The current password is wrong.' : m });
    }
  }

  const loadSessions = () => api<SessionInfo[]>('/api/v1/sessions').then(setSessions).catch(() => {});
  useEffect(() => {
    void loadSessions();
  }, []);

  async function restore(file: File) {
    setMsg('Restoring…');
    try {
      const parsed = parseBackup(await file.text());
      const taken = store.restoreBackup(parsed);
      await store.sync().catch(() => {});
      setMsg(
        (taken ? 'Backup restored: ' + taken + (taken === 1 ? ' item' : ' items') + ' added or updated.' : 'Everything in this backup is already here.') +
          (parsed.skipped ? ' ' + parsed.skipped + ' damaged ' + (parsed.skipped === 1 ? 'row was' : 'rows were') + ' left out.' : ''),
      );
    } catch (e) {
      setMsg('Could not restore: ' + (e as Error).message);
    }
  }

  async function downloadBackup() {
    // Make sure the server has the latest edits before asking it for the file.
    await store.sync().catch(() => {});
    const auth = loadAuth()!;
    const res = await fetch(auth.baseUrl + '/api/v1/export/json', { headers: { authorization: 'Bearer ' + auth.token } });
    if (!res.ok) {
      setMsg('Could not download the backup (HTTP ' + res.status + ').');
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = 'open-autolog-backup-' + store.today() + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="page">
      <h1>Settings</h1>

      <AppearanceSection />

      <section className="card">
        <h3>Defaults</h3>
        <p className="muted small">Used for new vehicles and costs. They follow your account, so the phone app uses the same ones.</p>
        <label>
          Currency (three-letter code)
          <input
            value={currency}
            maxLength={3}
            onChange={(e) => {
              const c = e.target.value.toUpperCase();
              setCurrency(c);
              if (/^[A-Z]{3}$/.test(c)) setPref({ currency: c });
            }}
          />
        </label>
        <label>
          Odometer
          <select value={prefs.odometerUnit} onChange={(e) => setPref({ odometerUnit: e.target.value as Prefs['odometerUnit'] })}>
            {ODOMETER_UNITS.map((u) => (
              <option key={u} value={u}>
                {u === 'mi' ? 'Miles' : 'Kilometres'}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="card">
        <h3>Backup</h3>
        <p className="muted small">
          The backup file has everything: vehicles, expiry dates, service history, odometer readings, reminders and settings. Restore it here or in the
          phone app. Restoring the same file twice is safe.
        </p>
        <div className="row">
          <button className="primary" onClick={() => void downloadBackup()}>
            Download backup (.json)
          </button>
          <label className="file-button">
            Restore a backup
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void restore(f);
              }}
            />
          </label>
        </div>
        {msg && <p>{msg}</p>}
      </section>

      <section className="card">
        <h3>Sync</h3>
        <p className="muted small">
          {store.pendingCount()} local change(s) waiting · last sync {store.lastSyncAt ? new Date(store.lastSyncAt).toLocaleTimeString() : 'never'}
          {store.lastSyncError && <span className="error"> · {store.lastSyncError}</span>}
        </p>
        <button onClick={() => void store.sync().catch(() => {})}>Sync now</button>
      </section>

      <section className="card">
        <h3>Devices &amp; tokens</h3>
        <ul className="list">
          {sessions.map((s) => (
            <li key={s.id} className="pad row between">
              <span>
                {s.name} {s.current && <span className="badge">this device</span>}
                <br />
                <span className="muted small">last used {new Date(s.lastUsedAt).toLocaleString()}</span>
              </span>
              {!s.current && (
                <button className="ghost small danger" onClick={() => void api('/api/v1/sessions/' + s.id, { method: 'DELETE' }).then(loadSessions)}>
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
        <button
          onClick={async () => {
            const name = await dialog.prompt({ title: 'Create API token', message: 'For scripts. The token is shown once.', placeholder: 'Name, e.g. backup script', confirmText: 'Create' });
            if (!name) return;
            const r = await api<{ token: string }>('/api/v1/tokens', { method: 'POST', body: JSON.stringify({ name }) });
            setNewToken(r.token);
            void loadSessions();
          }}
        >
          Create API token
        </button>
        {newToken && (
          <p className="small">
            Copy now, it won't be shown again: <code>{newToken}</code>
          </p>
        )}
      </section>

      <section className="card">
        <h3>Password</h3>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void changePassword();
          }}
        >
          <input type="text" autoComplete="username" value={username} readOnly hidden />
          <label>
            Current password
            <input type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
          </label>
          <div className="form-grid">
            <label>
              New password
              <input type="password" autoComplete="new-password" minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
            </label>
            <label>
              New password again
              <input type="password" autoComplete="new-password" minLength={8} value={again} onChange={(e) => setAgain(e.target.value)} required />
            </label>
          </div>
          <p className="muted small">At least 8 characters. Changing it signs out every other device and API token.</p>
          {pwMsg && <p className={pwMsg.ok ? '' : 'error'}>{pwMsg.text}</p>}
          <button type="submit">Change password</button>
        </form>
      </section>

      <section className="card">
        <h3>Account</h3>
        <p className="muted small">Signed in as {username}. Signing out removes the copy of your data kept in this browser; it stays on the server.</p>
        <button
          className="danger"
          onClick={async () => {
            if (store.pendingCount() > 0) {
              await store.sync().catch(() => {});
              if (store.pendingCount() > 0 && !(await dialog.confirm({ title: 'Sign out anyway?', message: store.pendingCount() + ' change(s) have not reached the server yet and will be lost.', confirmText: 'Sign out', destructive: true }))) return;
            }
            await api('/api/v1/auth/logout', { method: 'POST' }).catch(() => {});
            await store.reset();
            onLogout();
          }}
        >
          Sign out
        </button>
      </section>

      <p className="muted small">Open Autolog · © ernest-it. All rights reserved.</p>
    </div>
  );
}
