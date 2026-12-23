// Local notifications before registration, inspection and insurance run out. They are
// scheduled on the phone, so they work with no server and no internet.

import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { planNotices, type AutologStore } from '@open-autolog/shared';

const CHANNEL = 'expiry';
const PREFIX = 'oa:';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldPlaySound: false, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }),
});

/** Asks for permission. Call from a button or right after the person adds an expiry date. */
export async function allowNotices(): Promise<boolean> {
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNEL, {
        name: 'Expiry reminders',
        description: 'Before registration, inspection or insurance runs out',
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    const p = await Notifications.getPermissionsAsync();
    if (p.granted) return true;
    return p.canAskAgain ? (await Notifications.requestPermissionsAsync()).granted : false;
  } catch {
    return false;
  }
}

export async function noticesAllowed(): Promise<boolean> {
  try {
    return (await Notifications.getPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

let running: Promise<void> | null = null;
let again = false;

/** Replaces everything this app has scheduled with the current plan. Never prompts. */
export function rescheduleNotices(store: AutologStore): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      try {
        const scheduled = await Notifications.getAllScheduledNotificationsAsync();
        await Promise.all(
          scheduled.filter((n) => n.identifier.startsWith(PREFIX)).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {})),
        );
        const enabled = store.setting<{ notifications?: boolean }>('prefs', {}).notifications !== false;
        if (!enabled || !(await noticesAllowed())) continue;
        if (Platform.OS === 'android') await allowNotices(); // makes sure the channel exists
        const now = Date.now();
        for (const n of planNotices(store.all('vehicles'), store.all('complianceItems'), store.all('reminders'), store.today())) {
          const [y, m, d] = n.day.split('-').map(Number);
          const at = new Date(y!, m! - 1, d!, 9, 0, 0);
          // A notice for today whose 9:00 has passed is shown a minute from now instead of dropped.
          const date = at.getTime() > now + 30_000 ? at : new Date(now + 60_000);
          await Notifications.scheduleNotificationAsync({
            identifier: PREFIX + n.id,
            content: { title: n.title, body: n.body },
            trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId: CHANNEL },
          });
        }
      } catch (e) {
        console.warn('Could not schedule reminders', e);
      }
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}
