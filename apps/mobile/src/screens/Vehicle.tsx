import { Pressable, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { costTotals, kindName, reminderState, type Reminder, type ReminderState } from '@open-autolog/shared';
import { useNav } from '../nav';
import { useStore } from '../state';
import { Button, Card, Header, IconButton, Screen, StatusPill, T, describeDays, formatDay, formatMoney, formatNumber, useTheme, type IconName } from '../ui';
import { vehicleSubtitle } from './Home';

const KIND_ICON: Record<string, IconName> = {
  registration: 'document-text-outline',
  inspection: 'shield-checkmark-outline',
  insurance: 'umbrella-outline',
  other: 'pricetag-outline',
};

const REMINDER_PILL: Record<ReminderState, { status: 'ok' | 'soon' | 'expired' | 'missing'; text: string }> = {
  overdue: { status: 'expired', text: 'Overdue' },
  due_soon: { status: 'soon', text: 'Due soon' },
  upcoming: { status: 'ok', text: 'Upcoming' },
  done: { status: 'missing', text: 'Done' },
};

export function VehicleScreen({ id }: { id: string }) {
  const t = useTheme();
  const nav = useNav();
  const store = useStore();
  const v = store.get('vehicles', id);
  if (!v) {
    return (
      <View style={{ flex: 1 }}>
        <Header title="Vehicle" onBack={nav.pop} />
        <Screen>
          <T muted>This vehicle is no longer here.</T>
        </Screen>
      </View>
    );
  }
  const today = store.today();
  const odometer = store.odometer(id);
  const badges = store.badges(id);
  const records = store.all('maintenanceRecords').filter((r) => r.vehicleId === id).sort((a, b) => (a.performedOn < b.performedOn ? 1 : -1));
  const reminders = store.all('reminders').filter((r) => r.vehicleId === id && !r.completedOn);
  const order: ReminderState[] = ['overdue', 'due_soon', 'upcoming', 'done'];
  const withState = reminders
    .map((r) => ({ r, state: reminderState(r, today, odometer) }))
    .sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || (a.r.dueOn ?? '9').localeCompare(b.r.dueOn ?? '9'));
  const totals = costTotals([...records, ...store.all('complianceItems').filter((c) => c.vehicleId === id)]);
  const sub = vehicleSubtitle(v);

  const dueText = (r: Reminder) =>
    [r.dueOn ? formatDay(r.dueOn) : null, r.dueOdometer != null ? `${formatNumber(r.dueOdometer)} ${v.odometerUnit}` : null].filter(Boolean).join(' or ') || 'No due date';

  return (
    <View style={{ flex: 1 }}>
      <Header title={v.name} onBack={nav.pop} right={<IconButton icon="create-outline" label="Edit vehicle" onPress={() => nav.push({ name: 'vehicleForm', id })} />} />
      <Screen>
        {sub || v.plate || v.vin ? (
          <Card>
            {sub ? <T bold>{sub}</T> : null}
            {v.plate ? <T muted>Plate {[v.plate, v.plateRegion].filter(Boolean).join(' · ')}</T> : null}
            {v.vin ? <T muted selectable>VIN {v.vin}</T> : null}
            {v.color ? <T muted>{v.color}</T> : null}
          </Card>
        ) : null}

        <SectionTitle title="Must not expire" />
        <Card style={{ padding: 0 }}>
          {badges.map((b, i) => (
            <Pressable
              key={b.kind + (b.label ?? '')}
              accessibilityRole="button"
              onPress={() => nav.push({ name: 'compliance', vehicleId: id, kind: b.kind, id: b.item?.id })}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, opacity: pressed ? 0.6 : 1, borderTopWidth: i ? 1 : 0, borderTopColor: t.border })}
            >
              <Ionicons name={KIND_ICON[b.kind]!} size={24} color={t.muted} />
              <View style={{ flex: 1, gap: 4 }}>
                <T bold>{kindName(b.kind, b.label)}</T>
                <T small muted>
                  {b.item ? `Until ${formatDay(b.item.expiresOn)}` : 'Tap to add the expiry date'}
                </T>
              </View>
              <StatusPill status={b.status} text={describeDays(b.status, b.daysLeft)} />
            </Pressable>
          ))}
        </Card>
        <Button title="Track something else" icon="add" variant="ghost" onPress={() => nav.push({ name: 'compliance', vehicleId: id, kind: 'other' })} />

        <SectionTitle title="Odometer" />
        <Card onPress={() => nav.push({ name: 'odometer', vehicleId: id })} style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Ionicons name="speedometer-outline" size={24} color={t.muted} />
          <T bold style={{ flex: 1, marginLeft: 12, fontSize: 18 }}>
            {odometer != null ? `${formatNumber(odometer)} ${v.odometerUnit}` : 'Not recorded'}
          </T>
          <T style={{ color: t.accent, fontWeight: '700' }}>Update</T>
        </Card>

        <SectionTitle title="Reminders" />
        {withState.length ? (
          <Card style={{ padding: 0 }}>
            {withState.map(({ r, state }, i) => (
              <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', borderTopWidth: i ? 1 : 0, borderTopColor: t.border }}>
                <Pressable accessibilityRole="button" onPress={() => nav.push({ name: 'reminder', vehicleId: id, id: r.id })} style={({ pressed }) => ({ flex: 1, padding: 16, gap: 4, opacity: pressed ? 0.6 : 1 })}>
                  <T bold>{r.title}</T>
                  <T small muted>
                    {dueText(r)}
                  </T>
                  <StatusPill status={REMINDER_PILL[state].status} text={REMINDER_PILL[state].text} />
                </Pressable>
                <IconButton icon="checkmark-done-circle-outline" label={`Mark ${r.title} done`} color={t.accent} onPress={() => store.completeReminder(r.id)} />
              </View>
            ))}
          </Card>
        ) : null}
        <Button title="Add a reminder" icon="add" variant="ghost" onPress={() => nav.push({ name: 'reminder', vehicleId: id })} />

        <SectionTitle title="Service history" />
        {records.length ? (
          <Card style={{ padding: 0 }}>
            {records.map((r, i) => (
              <Pressable key={r.id} accessibilityRole="button" onPress={() => nav.push({ name: 'maintenance', vehicleId: id, id: r.id })} style={({ pressed }) => ({ padding: 16, gap: 2, opacity: pressed ? 0.6 : 1, borderTopWidth: i ? 1 : 0, borderTopColor: t.border })}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <T bold style={{ flex: 1 }} numberOfLines={1}>
                    {r.title}
                  </T>
                  {r.costCents != null ? <T bold>{formatMoney(r.costCents, r.currency ?? 'USD')}</T> : null}
                </View>
                <T small muted>
                  {[formatDay(r.performedOn), r.odometer != null ? `${formatNumber(r.odometer)} ${v.odometerUnit}` : null, r.shop].filter(Boolean).join(' · ')}
                </T>
              </Pressable>
            ))}
          </Card>
        ) : null}
        <Button title="Add a service record" icon="add" variant="ghost" onPress={() => nav.push({ name: 'maintenance', vehicleId: id })} />

        {Object.keys(totals).length ? (
          <Card>
            <T small bold muted>
              Total spent
            </T>
            {Object.entries(totals).map(([currency, cents]) => (
              <T key={currency} bold style={{ fontSize: 20 }}>
                {formatMoney(cents, currency)}
              </T>
            ))}
          </Card>
        ) : null}

        {v.notes ? (
          <Card>
            <T small bold muted>
              Notes
            </T>
            <T>{v.notes}</T>
          </Card>
        ) : null}
      </Screen>
    </View>
  );
}

function SectionTitle({ title }: { title: string }) {
  return (
    <T small bold muted style={{ marginTop: 8, textTransform: 'uppercase', letterSpacing: 0.6 }}>
      {title}
    </T>
  );
}
