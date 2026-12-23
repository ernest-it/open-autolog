import { useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { normalizeServerUrl, type Account } from '../state';
import { Button, Card, Field, Header, Input, Screen, T, useTheme, type IconName } from '../ui';

const POINTS: [IconName, string][] = [
  ['notifications-outline', 'Reminders before registration, inspection and insurance run out'],
  ['construct-outline', 'Service history, odometer and costs for every vehicle'],
  ['lock-closed-outline', 'Everything stays on this phone unless you add your own server'],
];

/** Signing in to a self-hosted server. `welcome` adds the first-run introduction. */
export function ConnectScreen({ onDone, welcome, onBack }: { onDone: (a: Account) => void; welcome?: boolean; onBack?: () => void }) {
  const t = useTheme();
  const [url, setUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [showServer, setShowServer] = useState(!welcome);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<{ registrationOpen: boolean; version: string } | null>(null);

  async function check() {
    setError(null);
    setBusy(true);
    const address = normalizeServerUrl(url);
    try {
      const res = await fetch(`${address}/api/v1/server-info`);
      const body = await res.json();
      if (body.name !== 'open-autolog') throw new Error('that address is not an Open Autolog server');
      setInfo(body);
    } catch (e) {
      const msg = (e as Error).message;
      const hint = /SSL|TLS|certificate/i.test(msg) ? ' If your server has no HTTPS, start the address with http://' : '';
      setError(`Could not reach ${address}: ${msg}.${hint}`);
    } finally {
      setBusy(false);
    }
  }

  async function auth(mode: 'login' | 'register') {
    setError(null);
    setBusy(true);
    try {
      const baseUrl = normalizeServerUrl(url);
      const res = await fetch(`${baseUrl}/api/v1/auth/${mode}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password, deviceName: `${Platform.OS} app` }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.issues?.map((i: { message: string }) => i.message).join(', ') ?? body.error);
      onDone({ server: { baseUrl, token: body.token, username: body.user.username } });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      {!welcome ? <Header title="Connect a server" onBack={onBack} /> : null}
      <Screen>
        {welcome ? (
          <>
            <View style={{ alignItems: 'center', marginTop: 32, marginBottom: 8 }}>
              <Image source={require('../../assets/icon.png')} style={{ width: 88, height: 88, borderRadius: 22 }} accessibilityIgnoresInvertColors />
              <T bold style={{ fontSize: 30, lineHeight: 36, marginTop: 16 }}>
                Open Autolog
              </T>
              <T muted style={{ textAlign: 'center', marginTop: 4 }}>
                Never miss a registration, inspection or insurance date again. No account needed.
              </T>
            </View>
            {POINTS.map(([icon, text]) => (
              <View key={text} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8 }}>
                <Ionicons name={icon} size={22} color={t.accent} />
                <T style={{ flex: 1 }}>{text}</T>
              </View>
            ))}
            <Button title="Start on this phone" icon="arrow-forward" variant="primary" style={{ marginTop: 12 }} onPress={() => onDone({ server: null })} />
            <T small muted style={{ textAlign: 'center' }}>
              You can connect a server later in Settings, and save a backup file any time.
            </T>
          </>
        ) : null}
        {!showServer ? (
          <Button title="I have a server" icon="server-outline" variant="ghost" onPress={() => setShowServer(true)} />
        ) : (
          <Card>
            <T small muted>
              A self-hosted Open Autolog server keeps your devices in sync. The phone keeps working offline and syncs when it can reach the server.
            </T>
            <Field label="Server address">
              <Input
                value={url}
                onChangeText={(v) => {
                  setUrl(v);
                  setInfo(null);
                }}
                placeholder="192.168.1.10:8080 or autolog.example.com"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
            </Field>
            {!info ? <Button title="Connect" variant="primary" onPress={check} disabled={!url.trim() || busy} /> : null}
            {info ? (
              <View style={{ gap: 8 }}>
                <T small muted>
                  Found the server (version {info.version}).
                </T>
                <Input value={username} onChangeText={setUsername} placeholder="Username" autoCapitalize="none" autoCorrect={false} />
                <Input value={password} onChangeText={setPassword} placeholder="Password" secureTextEntry />
                <Button title="Sign in" variant="primary" onPress={() => auth('login')} disabled={busy || !username || !password} />
                {info.registrationOpen ? (
                  <Button title="Create account" onPress={() => auth('register')} disabled={busy || username.trim().length < 2 || password.length < 8} />
                ) : null}
                {info.registrationOpen ? (
                  <T small muted>
                    A new account needs a password of at least 8 characters.
                  </T>
                ) : null}
              </View>
            ) : null}
            {busy ? <ActivityIndicator /> : null}
            {error ? (
              <T small style={{ color: t.danger }}>
                {error}
              </T>
            ) : null}
          </Card>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}
