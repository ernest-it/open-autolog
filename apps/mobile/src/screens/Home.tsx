import { View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { expirySummary, kindName, worstStatus, type Vehicle } from '@open-autolog/shared';
import { useNav } from '../nav';
import { useStore } from '../state';
import { CroppedPhoto } from './Crop';
import { Button, Card, Header, IconButton, Screen, StatusPill, T, describeDays, useTheme } from '../ui';

export function vehicleSubtitle(v: Vehicle): string {
  return [v.year, v.make, v.model, v.trim].filter(Boolean).join(' ');
}

export function HomeScreen() {
  const t = useTheme();
  const nav = useNav();
  const store = useStore();
  const vehicles = store.vehicles();
  const today = store.today();
  const summary = expirySummary(store.all('complianceItems'), vehicles.map((v) => v.id), today);

  return (
    <View style={{ flex: 1 }}>
      <Header title="Vehicles" right={<IconButton icon="settings-outline" label="Settings" onPress={() => nav.push({ name: 'settings' })} />} />
      <Screen>
        {vehicles.length === 0 ? (
          <Card style={{ alignItems: 'center', paddingVertical: 32 }}>
            <Ionicons name="car-sport-outline" size={56} color={t.muted} />
            <T bold style={{ fontSize: 20, marginTop: 8 }}>
              Add your first vehicle
            </T>
            <T muted style={{ textAlign: 'center' }}>
              Then add when its registration, inspection and insurance run out, and this app will remind you ahead of time.
            </T>
            <Button title="Add a vehicle" icon="add" variant="primary" style={{ marginTop: 12, alignSelf: 'stretch' }} onPress={() => nav.push({ name: 'vehicleForm' })} />
          </Card>
        ) : (
          <>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <SummaryTile label="Expired" value={summary.expired} alert={summary.expired > 0} />
              <SummaryTile label="30 days" value={summary.within30} warn={summary.within30 > 0} />
              <SummaryTile label="60 days" value={summary.within60} />
              <SummaryTile label="90 days" value={summary.within90} />
            </View>
            {vehicles.map((v) => {
              const badges = store.badges(v.id);
              const worst = worstStatus(badges);
              const sub = vehicleSubtitle(v);
              const photo = store.photo(v.id);
              return (
                <Card key={v.id} onPress={() => nav.push({ name: 'vehicle', id: v.id })} style={{ padding: 0, overflow: 'hidden' }}>
                  {photo ? <CroppedPhoto photo={photo} /> : null}
                  <View style={{ backgroundColor: t.status[worst].bg, paddingHorizontal: 16, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <Ionicons name="car-sport" size={34} color={t.status[worst].fg} />
                    <View style={{ flex: 1 }}>
                      <T bold numberOfLines={1} style={{ fontSize: 19 }}>
                        {v.name}
                      </T>
                      {sub || v.plate ? (
                        <T small muted numberOfLines={1}>
                          {[sub, v.plate].filter(Boolean).join(' · ')}
                        </T>
                      ) : null}
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={t.muted} />
                  </View>
                  <View style={{ paddingHorizontal: 16, paddingBottom: 14, paddingTop: 4, gap: 8 }}>
                    {badges.map((b) => (
                      <View key={b.kind + (b.label ?? '')} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <T style={{ flex: 1 }} numberOfLines={1}>
                          {kindName(b.kind, b.label)}
                        </T>
                        <StatusPill status={b.status} text={describeDays(b.status, b.daysLeft)} />
                      </View>
                    ))}
                  </View>
                </Card>
              );
            })}
            <Button title="Add a vehicle" icon="add" onPress={() => nav.push({ name: 'vehicleForm' })} />
          </>
        )}
      </Screen>
    </View>
  );
}

function SummaryTile({ label, value, alert, warn }: { label: string; value: number; alert?: boolean; warn?: boolean }) {
  const t = useTheme();
  const c = alert ? t.status.expired : warn ? t.status.soon : null;
  return (
    <View style={{ flex: 1, backgroundColor: c ? c.bg : t.surface, borderRadius: 14, paddingVertical: 10, alignItems: 'center' }} accessible accessibilityLabel={`${label}: ${value}`}>
      <T bold style={{ fontSize: 22, color: c ? c.fg : t.text }}>
        {value}
      </T>
      <T small style={{ color: c ? c.fg : t.muted }}>
        {label}
      </T>
    </View>
  );
}
