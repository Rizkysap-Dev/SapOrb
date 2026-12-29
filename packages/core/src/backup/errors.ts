export type BackupErrorCode =
  | "unreadable"
  | "unknown_format"
  | "newer_version"
  | "invalid_data"
  | "wrong_password"
  | "weak_password";

export class BackupError extends Error {
  constructor(
    readonly code: BackupErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "BackupError";
  }
}
