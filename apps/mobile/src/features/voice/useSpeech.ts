import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { localeFor } from "../../i18n";
import { useProfile } from "../../state/AppProvider";
import { useLock } from "../../state/LockProvider";
import { joinTranscript, type SpeechProblem, speechProblem } from "./helpers";

const SILENCE = 2000;
const NO_INPUT = 8000;
const STOP_TIMEOUT = 1500;
const MAX_LENGTH = 60_000;
const CONTINUOUS = Platform.OS === "ios" || (Platform.OS === "android" && Number(Platform.Version) >= 33);

/** The hook currently using the shared recognizer. */
let owner: object | null = null;
/** Resolves once a cancelled session has fully closed. */
let closing: Promise<void> = Promise.resolve();

function abortRecognizer() {
  closing = new Promise((resolve) => {
    const done = () => {
      clearTimeout(timeout);
      subscription.remove();
      resolve();
    };
    const subscription = ExpoSpeechRecognitionModule.addListener("end", done);
    const timeout = setTimeout(done, 800);
    ExpoSpeechRecognitionModule.abort();
  });
}

interface Options {
  onResult: (text: string) => void;
  onEmpty?: () => void;
  vocabulary?: string[];
}

/** Turns speech into text with the device's recognizer. */
export function useSpeech(options: Options) {
  const profile = useProfile();
  const { withoutLocking } = useLock();
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [level, setLevel] = useState(0);
  const [problem, setProblem] = useState<SpeechProblem | null>(null);

  const self = useRef({}).current;
  const latest = useRef(options);
  latest.current = options;
  const active = useRef(false);
  const starting = useRef(false);
  const generation = useRef(0);
  const stopping = useRef(false);
  const autoStop = useRef(true);
  const done = useRef("");
  const current = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const limit = useRef<ReturnType<typeof setTimeout> | null>(null);

  const finish = useCallback(
    (commit: boolean) => {
      if (!active.current) return;
      active.current = false;
      stopping.current = false;
      if (timer.current) clearTimeout(timer.current);
      if (limit.current) clearTimeout(limit.current);
      timer.current = null;
      limit.current = null;
      if (owner === self) owner = null;
      const text = joinTranscript(done.current, current.current);
      setListening(false);
      setLevel(0);
      if (!commit) return;
      if (text) latest.current.onResult(text);
      else latest.current.onEmpty?.();
    },
    [self],
  );

  const stop = useCallback(() => {
    if (!active.current || stopping.current) return;
    stopping.current = true;
    if (timer.current) clearTimeout(timer.current);
    ExpoSpeechRecognitionModule.stop();
    timer.current = setTimeout(() => {
      abortRecognizer();
      finish(true);
    }, STOP_TIMEOUT);
  }, [finish]);

  const cancel = useCallback(() => {
    generation.current++;
    starting.current = false;
    if (!active.current) return;
    finish(false);
    abortRecognizer();
  }, [finish]);

  const arm = (delay: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(stop, delay);
  };

  const start = async ({ manual = false }: { manual?: boolean } = {}) => {
    if (active.current || starting.current) return false;
    starting.current = true;
    const attempt = ++generation.current;
    setProblem(null);
    try {
      if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
        setProblem("unavailable");
        return false;
      }
      let permission = await ExpoSpeechRecognitionModule.getPermissionsAsync();
      if (!permission.granted) {
        permission = await withoutLocking(() => ExpoSpeechRecognitionModule.requestPermissionsAsync());
      }
      if (!permission.granted) {
        setProblem("permission");
        return false;
      }
      await closing;
      if (attempt !== generation.current || owner) return false;

      owner = self;
      active.current = true;
      stopping.current = false;
      autoStop.current = !manual;
      done.current = "";
      current.current = "";
      setTranscript("");
      setListening(true);
      ExpoSpeechRecognitionModule.start({
        lang: localeFor(profile.language),
        interimResults: true,
        continuous: CONTINUOUS,
        maxAlternatives: 1,
        addsPunctuation: true,
        iosTaskHint: "dictation",
        androidAudioFocus: true,
        contextualStrings: latest.current.vocabulary?.slice(0, 60),
        volumeChangeEventOptions: { enabled: true, intervalMillis: 120 },
      });
      if (!manual) arm(NO_INPUT);
      limit.current = setTimeout(stop, MAX_LENGTH);
      return true;
    } catch {
      if (attempt === generation.current) {
        finish(false);
        setProblem("failed");
      }
      return false;
    } finally {
      if (attempt === generation.current) starting.current = false;
    }
  };

  useSpeechRecognitionEvent("result", (event) => {
    if (owner !== self || !active.current) return;
    const text = event.results[0]?.transcript.trim() ?? "";
    if (event.isFinal) {
      done.current = joinTranscript(done.current, text || current.current);
      current.current = "";
    } else if (text) {
      current.current = text;
    }
    setTranscript(joinTranscript(done.current, current.current));
    if (autoStop.current && !stopping.current && text) arm(SILENCE);
  });

  useSpeechRecognitionEvent("volumechange", (event) => {
    if (owner === self) setLevel(Math.max(0, Math.min(1, event.value / 10)));
  });

  useSpeechRecognitionEvent("error", (event) => {
    if (owner !== self || !active.current) return;
    if (!joinTranscript(done.current, current.current)) setProblem(speechProblem(event.error));
  });

  useSpeechRecognitionEvent("end", () => {
    if (owner === self) finish(true);
  });

  useEffect(() => cancel, [cancel]);

  return { listening, transcript, level, problem, start, stop, cancel };
}
