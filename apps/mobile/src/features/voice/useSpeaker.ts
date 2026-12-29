import * as Speech from "expo-speech";
import { useCallback, useEffect, useRef, useState } from "react";
import { localeFor } from "../../i18n";
import { useProfile } from "../../state/AppProvider";
import { speechChunks, speechText } from "./helpers";

const voices = new Map<string, Promise<string | undefined>>();

function bestVoice(locale: string): Promise<string | undefined> {
  let found = voices.get(locale);
  if (!found) {
    const language = locale.slice(0, 2);
    found = Speech.getAvailableVoicesAsync()
      .then((all) => {
        const matches = all.filter(
          (voice) =>
            voice.quality === Speech.VoiceQuality.Enhanced &&
            voice.language.toLowerCase().startsWith(language),
        );
        const exact = matches.find((voice) => voice.language.replace("_", "-") === locale);
        return (exact ?? matches[0])?.identifier;
      })
      .catch(() => undefined);
    voices.set(locale, found);
  }
  return found;
}

/** Reads replies aloud with the device's speech engine. */
export function useSpeaker() {
  const locale = localeFor(useProfile().language);
  const [speaking, setSpeaking] = useState(false);
  const turn = useRef(0);
  const watchdog = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clear = useCallback(() => {
    if (watchdog.current) clearTimeout(watchdog.current);
    watchdog.current = null;
  }, []);

  const stop = useCallback(() => {
    turn.current++;
    clear();
    setSpeaking(false);
    Speech.stop().catch(() => undefined);
  }, [clear]);

  const speak = useCallback(
    async (text: string, onDone: () => void) => {
      const id = ++turn.current;
      clear();
      const spoken = speechText(text);
      const chunks = speechChunks(spoken, Math.min(3000, Speech.maxSpeechInputLength || 3000));
      if (!chunks.length) {
        onDone();
        return;
      }
      setSpeaking(true);
      const end = () => {
        if (turn.current !== id) return;
        turn.current++;
        clear();
        setSpeaking(false);
        onDone();
      };
      const voice = await bestVoice(locale);
      if (turn.current !== id) return;
      // Some devices never report back when no speech engine is installed.
      watchdog.current = setTimeout(() => {
        Speech.stop().catch(() => undefined);
        end();
      }, 8000);
      try {
        chunks.forEach((chunk, index) => {
          Speech.speak(chunk, {
            language: locale,
            voice,
            useApplicationAudioSession: false,
            onStart:
              index === 0
                ? () => {
                    if (turn.current === id) clear();
                  }
                : undefined,
            onDone: index === chunks.length - 1 ? end : undefined,
            onStopped: end,
            onError: end,
          });
        });
      } catch {
        end();
      }
    },
    [locale, clear],
  );

  useEffect(() => stop, [stop]);

  return { speaking, speak, stop };
}
