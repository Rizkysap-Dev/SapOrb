import {
  AndroidImportance,
  cancelScheduledNotificationAsync,
  getAllScheduledNotificationsAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  SchedulableTriggerInputTypes,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
} from "expo-notifications";
import { Platform } from "react-native";

const FOCUS_ID = "focus-timer";
const CHANNEL = "focus";

let queue: Promise<void> = Promise.resolve();
const serial = (task: () => Promise<void>) => {
  queue = queue.then(task, task);
  return queue;
};

const cancel = () => cancelScheduledNotificationAsync(FOCUS_ID).catch(() => undefined);

export function cancelFocusAlert(): Promise<void> {
  return serial(cancel);
}

/** Schedules a local alert for the end of a focus timer. Failures leave the timer working. */
export async function scheduleFocusAlert(
  seconds: number,
  content: { title: string; body: string; channel: string },
): Promise<void> {
  return serial(() => schedule(seconds, content));
}

async function schedule(
  seconds: number,
  content: { title: string; body: string; channel: string },
): Promise<void> {
  try {
    await cancel();
    if (seconds < 1) return;
    if (Platform.OS === "android") {
      await setNotificationChannelAsync(CHANNEL, {
        name: content.channel,
        importance: AndroidImportance.HIGH,
      });
    }
    let permission = await getPermissionsAsync();
    if (!permission.granted && permission.canAskAgain) permission = await requestPermissionsAsync();
    if (!permission.granted) return;
    await scheduleNotificationAsync({
      identifier: FOCUS_ID,
      content: { title: content.title, body: content.body, sound: true },
      trigger: {
        type: SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: Math.ceil(seconds),
        channelId: CHANNEL,
      },
    });
  } catch (error) {
    console.warn(error);
  }
}

const REMINDERS = "reminders";

async function reminderChannel(name: string) {
  if (Platform.OS === "android") {
    await setNotificationChannelAsync(REMINDERS, { name, importance: AndroidImportance.DEFAULT });
  }
}

export async function requestReminders(channel: string): Promise<boolean> {
  try {
    await reminderChannel(channel);
    let permission = await getPermissionsAsync();
    if (!permission.granted && permission.canAskAgain) permission = await requestPermissionsAsync();
    return permission.granted;
  } catch {
    return false;
  }
}

export async function remindersAllowed(): Promise<boolean> {
  return getPermissionsAsync().then(
    (permission) => permission.granted,
    () => false,
  );
}

export interface Reminder {
  id: string;
  at: Date;
  title: string;
  body: string;
}

/** Replaces the scheduled bill reminders. Does nothing until permission is granted. */
export function syncBillReminders(reminders: Reminder[], channel: string): Promise<void> {
  return serial(async () => {
    try {
      const scheduled = await getAllScheduledNotificationsAsync();
      for (const item of scheduled) {
        if (item.identifier.startsWith("bill-")) await cancelScheduledNotificationAsync(item.identifier);
      }
      if (!reminders.length || !(await getPermissionsAsync()).granted) return;
      await reminderChannel(channel);
      for (const reminder of reminders.slice(0, 40)) {
        if (reminder.at.getTime() <= Date.now()) continue;
        await scheduleNotificationAsync({
          identifier: `bill-${reminder.id}`,
          content: { title: reminder.title, body: reminder.body },
          trigger: { type: SchedulableTriggerInputTypes.DATE, date: reminder.at, channelId: REMINDERS },
        });
      }
    } catch (error) {
      console.warn(error);
    }
  });
}

export function setDailyReminder(
  hour: number | null,
  content: { title: string; body: string; channel: string },
): Promise<void> {
  return serial(async () => {
    try {
      await cancelScheduledNotificationAsync("daily-review");
      if (hour === null || !(await getPermissionsAsync()).granted) return;
      await reminderChannel(content.channel);
      await scheduleNotificationAsync({
        identifier: "daily-review",
        content: { title: content.title, body: content.body },
        trigger: { type: SchedulableTriggerInputTypes.DAILY, hour, minute: 0, channelId: REMINDERS },
      });
    } catch (error) {
      console.warn(error);
    }
  });
}
