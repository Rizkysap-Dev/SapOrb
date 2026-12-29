import { type AiClient, type AiFetch, type AiImage, createAiClient } from "@saporb/core";
import { fetch as expoFetch } from "expo/fetch";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import type { AiCredentials } from "./secrets";

const fetcher: AiFetch = (url, init) => expoFetch(url, init as never);

export function aiClient(credentials: AiCredentials): AiClient {
  return createAiClient(credentials, fetcher);
}

export interface PickedImage extends AiImage {
  uri: string;
}

export class CameraDeniedError extends Error {}

export async function pickImage(source: "camera" | "library"): Promise<PickedImage | null> {
  if (source === "camera" && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
    throw new CameraDeniedError();
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 1 };
  const result =
    source === "camera"
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;

  const context = ImageManipulator.manipulate(asset.uri);
  const longest = Math.max(asset.width, asset.height);
  if (longest > 1280) context.resize(asset.width >= asset.height ? { width: 1280 } : { height: 1280 });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
  try {
    new File(saved.uri).delete();
  } catch {
    // The system clears the cache on its own.
  }
  if (!saved.base64) throw new Error("Could not read the image");
  return { mimeType: "image/jpeg", base64: saved.base64, uri: `data:image/jpeg;base64,${saved.base64}` };
}
