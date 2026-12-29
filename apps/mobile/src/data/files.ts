import { getDocumentAsync } from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import { isAvailableAsync, shareAsync } from "expo-sharing";

const MAX_IMPORT_BYTES = 100 * 1024 * 1024;

const exportDirectory = () => new Directory(Paths.cache, "exports");

/** Removes temporary exports left from an earlier share. */
export function clearExports(): void {
  try {
    const directory = exportDirectory();
    if (directory.exists) directory.delete();
  } catch {
    // The system clears the cache on its own.
  }
}

export async function shareFile(
  name: string,
  contents: string,
  type: { mimeType: string; UTI: string },
): Promise<void> {
  if (!(await isAvailableAsync())) throw new Error("Sharing is unavailable");
  clearExports();
  const directory = exportDirectory();
  directory.create({ intermediates: true, idempotent: true });
  const file = new File(directory, name);
  file.create({ overwrite: true });
  await file.write(contents);
  await shareAsync(file.uri, type);
}

export async function pickTextFile(): Promise<{ name: string; text: string } | null> {
  const result = await getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: false });
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;
  const file = new File(asset.uri);
  try {
    if ((asset.size ?? file.size) > MAX_IMPORT_BYTES) throw new FileTooLargeError();
    return { name: asset.name, text: await file.text() };
  } finally {
    try {
      if (file.exists) file.delete();
    } catch {
      // The system clears the cache on its own.
    }
  }
}

export class FileTooLargeError extends Error {
  constructor() {
    super("The file is too large");
    this.name = "FileTooLargeError";
  }
}
