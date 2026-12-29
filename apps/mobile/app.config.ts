import type { ConfigContext, ExpoConfig } from "expo/config";

/** Lets each user build with their own bundle identifier. */
export default ({ config }: ConfigContext): ExpoConfig => {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
  const iosId = env.SAPORB_IOS_BUNDLE_ID?.trim();
  const androidId = env.SAPORB_ANDROID_PACKAGE?.trim();
  return {
    ...config,
    name: config.name ?? "SapOrb",
    slug: config.slug ?? "saporb",
    ios: { ...config.ios, ...(iosId ? { bundleIdentifier: iosId } : {}) },
    android: { ...config.android, ...(androidId ? { package: androidId } : {}) },
  };
};
