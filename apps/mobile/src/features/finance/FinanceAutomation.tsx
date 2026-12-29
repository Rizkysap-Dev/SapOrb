import {
  formatMoney,
  getDeviceSetting,
  listBills,
  migrateLegacyFinance,
  runFinanceAutomation,
} from "@saporb/core";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { AppState } from "react-native";
import { getActions } from "../../data/database";
import { remindersAllowed, setDailyReminder, syncBillReminders } from "../../data/notifications";
import { localeFor } from "../../i18n";
import { useApp } from "../../state/AppProvider";
import { localDate } from "../growth/helpers";

export function readReminderHour(value: string | null): number | null {
  const hour = value ? Number(value) : Number.NaN;
  return Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : null;
}

/** Runs due finance automation and keeps reminders scheduled. */
export function FinanceAutomation() {
  const { t } = useTranslation();
  const { profile, revision, refresh } = useApp();
  const enabled = Boolean(profile?.modules.includes("finance"));
  const last = useRef("");

  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const profileId = profile?.id;
  useEffect(() => {
    if (!enabled || !profileId) return;
    const run = async () => {
      const actions = await getActions();
      const { imported } = await actions.execute(migrateLegacyFinance, {});
      const { sweeps, payments } = await actions.execute(runFinanceAutomation, {});
      if (imported || sweeps || payments) await refreshRef.current();
    };
    const attempt = () => void run().catch(console.error);
    attempt();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") attempt();
    });
    return () => subscription.remove();
  }, [enabled, profileId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision triggers updates.
  useEffect(() => {
    if (!profile) return;
    const timer = setTimeout(async () => {
      try {
        const actions = await getActions();
        const channel = t("bills.reminders");
        const bills = enabled ? (await actions.execute(listBills, {})).bills : [];
        const hour = enabled
          ? readReminderHour(await actions.execute(getDeviceSetting, { key: "daily_reminder" }))
          : null;
        const reminders = bills
          .filter((bill) => bill.active && bill.remind)
          .map((bill) => {
            const at = localDate(bill.nextDue);
            at.setHours(9, 0, 0, 0);
            return {
              id: bill.id,
              at,
              title: t("bills.reminderTitle", { name: bill.name }),
              body: t("bills.reminderBody", {
                amount: formatMoney(bill.amount, bill.currency, localeFor(profile.language)),
              }),
            };
          });
        const key = JSON.stringify([reminders, hour, profile.language, await remindersAllowed()]);
        if (key === last.current) return;
        last.current = key;
        await syncBillReminders(reminders, channel);
        await setDailyReminder(hour, {
          title: t("bills.dailyTitle"),
          body: t("bills.dailyBody"),
          channel,
        });
      } catch (error) {
        console.warn(error);
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [profile, enabled, revision, t]);

  return null;
}
