import {
  AndroidImportance,
  cancelScheduledNotificationAsync,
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
