import { LinearGradient as Fade } from "expo-linear-gradient";
import { memo, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { type VoicePhase, WAVE, wavePaths, waveY } from "./helpers";

const PARTICLES = Array.from({ length: 12 }, (_, i) => i);

/** The animated aurora wave at the bottom of Voice Studio. */
export const Wave = memo(function Wave({
  phase,
  level,
  width,
  height,
  background,
}: {
  phase: VoicePhase;
  level: number;
  width: number;
  height: number;
  background: string;
}) {
  const [frame, setFrame] = useState({ time: 0, amplitude: WAVE.idle.amplitude as number });
  const target = useRef({ phase, level });
  target.current = { phase, level };

  useEffect(() => {
    let id = 0;
    let last = Date.now();
    let time = 0;
    let amplitude: number = WAVE.idle.amplitude;
    let cancelled = false;
    const tick = () => {
      const now = Date.now();
      const elapsed = now - last;
      if (elapsed >= 33) {
        last = now;
        const { phase: current, level: volume } = target.current;
        const look = WAVE[current];
        const goal = current === "listening" ? look.amplitude * (0.6 + volume * 0.8) : look.amplitude;
        amplitude += (goal - amplitude) * 0.12;
        time += (Math.min(elapsed, 100) / 1000) * look.speed;
        setFrame({ time, amplitude });
      }
      id = requestAnimationFrame(tick);
    };
    AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (!cancelled && !reduced) id = requestAnimationFrame(tick);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(id);
    };
  }, []);

  const colors = WAVE[phase].colors;
  const { crest, fill } = wavePaths(width, height, frame.time, frame.amplitude);
  const back = wavePaths(width, height, frame.time * 0.8 + 1.4, frame.amplitude * 0.8);

  return (
    <View pointerEvents="none" style={{ width, height }}>
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id="aurora" x1="0" y1="0" x2="1" y2="0">
            {colors.map((color, i) => (
              <Stop key={color} offset={i / (colors.length - 1)} stopColor={color} />
            ))}
          </LinearGradient>
          <LinearGradient id="rim" x1="0" y1="0" x2="1" y2="0">
            {["#F0FFB8", "#FFFFFF", "#67E8F9", "#F5D0FE"].map((color, i) => (
              <Stop key={color} offset={i / 3} stopColor={color} />
            ))}
          </LinearGradient>
        </Defs>
        <Path d={back.fill} fill="url(#aurora)" opacity={0.25} />
        <Path d={fill} fill="url(#aurora)" opacity={0.45} />
        <Path d={crest} stroke="url(#aurora)" strokeWidth={28} strokeOpacity={0.18} fill="none" />
        <Path d={crest} stroke="url(#aurora)" strokeWidth={14} strokeOpacity={0.3} fill="none" />
        <Path d={crest} stroke="url(#rim)" strokeWidth={2} fill="none" />
        {phase !== "idle" &&
          PARTICLES.map((i) => {
            const seed = i * 1.73;
            const x = ((seed * 97.3) % 1) * width;
            const cycle = (frame.time * 0.25 + seed) % 1;
            const y = waveY(x, width, height, frame.time, frame.amplitude) - (14 + cycle * 68);
            return (
              <Circle
                key={i}
                cx={x}
                cy={y}
                r={1.3 + (i % 3) * 0.6}
                fill={colors[i % colors.length]}
                opacity={Math.sin(cycle * Math.PI) * 0.75}
              />
            );
          })}
      </Svg>
      <Fade colors={[`${background}00`, `${background}EB`, background]} style={styles.fade} />
    </View>
  );
});

const styles = StyleSheet.create({
  fade: { position: "absolute", left: 0, right: 0, bottom: 0, height: 130 },
});
