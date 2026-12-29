export const BACKUP_REMINDER_DAYS = 7;

export function exportName(prefix: string, extension: string, now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `${prefix}-${day}-${pad(now.getHours())}${pad(now.getMinutes())}.${extension}`;
}

export function parseTimestamp(value: string | null): number | null {
  const parsed = value ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function isBackupDue(lastBackupAt: number | null, createdAt: number, now: number): boolean {
  return now - (lastBackupAt ?? createdAt) >= BACKUP_REMINDER_DAYS * 24 * 60 * 60_000;
}
