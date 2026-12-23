import { useEffect, useState } from 'react';
import { Alert, Linking, Switch, View } from 'react-native';
import Constants from 'expo-constants';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { ODOMETER_UNITS, parseBackup } from '@open-autolog/shared';
import { useNav } from '../nav';
import { allowNotices, noticesAllowed, rescheduleNotices } from '../notify';
import { DEFAULT_PREFS, usePrefs, useStore, type Account, type Prefs } from '../state';
import { Button, Card, Chips, Field, Header, Input, Screen, T, useTheme } from '../ui';

const UNIT_OPTIONS = ODOMETER_UNITS.map((u) => ({ value: u, label: u === 'mi' ? 'Miles' : 'Kilometres' }));

export function SettingsScreen({ account, onDisconnect }: { account: Account; onDisconnect: () => void }) {
  const t = useTheme();
  const nav = useNav();
  const store = useStore();
  const prefs = usePrefs();
  const [currency, setCurrency] = useState(prefs.currency);
  const [allowed, setAllowed] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void noticesAllowed().then(setAllowed);
  }, [prefs.notifications]);

  const setPrefs = (patch: Partial<Prefs>) => store.setSetting('prefs', { ...DEFAULT_PREFS, ...store.setting<Partial<Prefs>>('prefs', {}), ...patch });

  async function toggleNotices(on: boolean) {
    setPrefs({ notifications: on });
    if (on) setAllowed(await allowNotices());
    void rescheduleNotices(store);
  }

  async function saveBackup() {
    try {
      const file = new File(Paths.cache, `open-autolog-backup-${store.today()}.json`);
      if (file.exists) file.delete();
      file.create();
      file.write(JSON.stringify(store.backup()));
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Backup', 'Sharing is not available on this device.');
        return;
      }
      await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Save your Open Autolog backup' });
    } catch (e) {
      Alert.alert('Could not save the backup', (e as Error).message);
    }
  }

  async function restoreBackup() {
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', '*/*'], copyToCacheDirectory: true });
      if (res.canceled || !res.assets[0]) return;
      const parsed = parseBackup(await new File(res.assets[0].uri).text());
      const taken = store.restoreBackup(parsed);
      Alert.alert('Backup restored', `${taken} items were added or updated.${parsed.skipped ? ` ${parsed.skipped} could not be read and were left out.` : ''} Anything newer on this phone was kept.`);
    } catch (e) {
      Alert.alert('Could not restore', (e as Error).message);
    }
  }

  async function syncNow() {
    setBusy(true);
    try {
      await store.sync();
    } catch {
      // lastSyncError is shown below
    } finally {
      setBusy(false);
    }
  }

  const pending = store.pendingCount();

  return (
    <View style={{ flex: 1 }}>
      <Header title="Settings" onBack={nav.pop} />
      <Screen>
        <Card>
          <T bold>Reminders</T>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <T style={{ flex: 1 }}>Notify me before things expire</T>
            <Switch value={prefs.notifications} onValueChange={toggleNotices} accessibilityLabel="Notify me before things expire" />
          </View>
          <T small muted>
            30 days, 7 days and 1 day before, and on the day, at 9:00. Sent by this phone; no internet needed.
          </T>
          {prefs.notifications && !allowed ? (
            <>
              <T small style={{ color: t.danger }}>
                Notifications are turned off for this app in the phone's settings, so reminders cannot be shown.
              </T>
              <Button title="Open phone settings" onPress={() => void Linking.openSettings()} />
            </>
          ) : null}
        </Card>

        <Card>
          <T bold>Defaults</T>
          <Field label="Odometer for new vehicles">
            <Chips value={prefs.odometerUnit} options={UNIT_OPTIONS} onChange={(odometerUnit) => setPrefs({ odometerUnit })} />
          </Field>
          <Field label="Currency" hint="Three-letter code, e.g. USD, EUR, GBP. Used for new costs.">
            <Input
              value={currency}
              onChangeText={(v) => {
                const code = v.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
                setCurrency(code);
                if (code.length === 3) setPrefs({ currency: code });
              }}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={3}
            />
          </Field>
        </Card>

        <Card>
          <T bold>Backup</T>
          <T small muted>
            A backup file holds everything: vehicles, dates, service history and reminders. Keep one somewhere other than this phone.
          </T>
          <Button title="Save a backup file" icon="download-outline" onPress={saveBackup} />
          <Button title="Restore from a backup file" icon="folder-open-outline" onPress={restoreBackup} />
        </Card>

        <Card>
          <T bold>Server</T>
          {account.server ? (
            <>
              <T>
                Signed in as {account.server.username} on {account.server.baseUrl}
              </T>
              <T small muted>
                {store.lastSyncError
                  ? `Last sync failed: ${store.lastSyncError}`
                  : pending
                    ? `${pending} change${pending === 1 ? '' : 's'} waiting to sync`
                    : store.lastSyncAt
                      ? `In sync. Last synced ${new Date(store.lastSyncAt).toLocaleTimeString()}`
                      : 'Not synced yet'}
              </T>
              <Button title={busy ? 'Syncing...' : 'Sync now'} icon="sync-outline" disabled={busy} onPress={syncNow} />
              <Button
                title="Disconnect"
                variant="danger"
                onPress={() =>
                  Alert.alert('Disconnect from the server?', 'Your data stays on this phone and on the server. This phone stops syncing.', [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Disconnect', style: 'destructive', onPress: onDisconnect },
                  ])
                }
              />
            </>
          ) : (
            <>
              <T small muted>
                Everything is kept on this phone only. Connect your own Open Autolog server to sync with other devices; what is on this phone is sent to it.
              </T>
              <Button title="Connect a server" icon="server-outline" onPress={() => nav.push({ name: 'connect' })} />
            </>
          )}
        </Card>

        <T small muted style={{ textAlign: 'center' }}>
          Open Autolog {Constants.expoConfig?.version ?? ''}
        </T>
      </Screen>
    </View>
  );
}
