import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, BackHandler, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { NavContext, type Nav, type Route } from './src/nav';
import { ConnectScreen } from './src/screens/Connect';
import { CropScreen } from './src/screens/Crop';
import { ComplianceForm, DocumentForm, MaintenanceForm, OdometerForm, ReminderForm, VehicleForm } from './src/screens/Forms';
import { HomeScreen } from './src/screens/Home';
import { SettingsScreen } from './src/screens/Settings';
import { VehicleScreen } from './src/screens/Vehicle';
import { initStore, loadAccount, saveAccount, store, type Account } from './src/state';
import { ThemeProvider, useTheme } from './src/ui';

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <Root />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function Root() {
  const t = useTheme();
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [ready, setReady] = useState(false);
  const [stack, setStack] = useState<Route[]>([{ name: 'home' }]);

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(t.bg).catch(() => {});
  }, [t.bg]);

  useEffect(() => {
    void (async () => {
      const saved = await loadAccount();
      if (saved) await initStore(saved);
      setAccount(saved);
      setReady(true);
    })();
  }, []);

  /** Switches where the data lives, taking along what is already on this phone. */
  const switchAccount = useCallback(async (next: Account, carryOver: boolean) => {
    setReady(false);
    const carry = carryOver && store ? store.backup().data : undefined;
    await initStore(next, carry);
    await saveAccount(next);
    setAccount(next);
    setStack([{ name: 'home' }]);
    setReady(true);
  }, []);

  const nav = useMemo<Nav>(
    () => ({
      push: (r) => setStack((s) => [...s, r]),
      pop: () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)),
      replace: (r) => setStack((s) => [...s.slice(0, -1), r]),
    }),
    [],
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stack.length <= 1) return false;
      nav.pop();
      return true;
    });
    return () => sub.remove();
  }, [stack.length, nav]);

  const route = stack[stack.length - 1]!;
  let body;
  if (!ready || account === undefined) {
    body = (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color={t.accent} />
      </View>
    );
  } else if (account === null) {
    body = <ConnectScreen welcome onDone={(a) => void switchAccount(a, false)} />;
  } else {
    // The key gives every screen fresh form state.
    const key = stack.length + ':' + JSON.stringify(route);
    body =
      route.name === 'vehicle' ? <VehicleScreen key={key} id={route.id} />
      : route.name === 'vehicleForm' ? <VehicleForm key={key} id={route.id} />
      : route.name === 'compliance' ? <ComplianceForm key={key} vehicleId={route.vehicleId} kind={route.kind} id={route.id} />
      : route.name === 'maintenance' ? <MaintenanceForm key={key} vehicleId={route.vehicleId} id={route.id} />
      : route.name === 'odometer' ? <OdometerForm key={key} vehicleId={route.vehicleId} />
      : route.name === 'reminder' ? <ReminderForm key={key} vehicleId={route.vehicleId} id={route.id} />
      : route.name === 'crop' ? <CropScreen key={key} attachmentId={route.attachmentId} />
      : route.name === 'document' ? <DocumentForm key={key} vehicleId={route.vehicleId} />
      : route.name === 'settings' ? <SettingsScreen key={key} account={account} onDisconnect={() => void switchAccount({ server: null }, true)} />
      : route.name === 'connect' ? <ConnectScreen key={key} onBack={nav.pop} onDone={(a) => void switchAccount(a, true)} />
      : <HomeScreen />;
  }

  return (
    <NavContext.Provider value={nav}>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>{body}</SafeAreaView>
    </NavContext.Provider>
  );
}
