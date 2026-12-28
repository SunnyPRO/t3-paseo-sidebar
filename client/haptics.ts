/// <reference lib="dom" />
import { Platform } from "react-native";

type Haptics = { impactAsync?: (style: "light" | "medium" | "heavy") => Promise<void> };

/**
 * One short tick, as a hold takes effect. Paseo's phone apps carry Expo's haptics, which plugins cannot
 * import, so this asks the app for the native module by name; without it nothing happens. React
 * Native's own Vibration is no substitute: on iOS it is a long buzz.
 */
export function tick() {
  try {
    if (Platform.OS === "web") {
      navigator.vibrate?.(12);
      return;
    }
    const { expo } = globalThis as { expo?: { modules?: { ExpoHaptics?: Haptics } } };
    void expo?.modules?.ExpoHaptics?.impactAsync?.("medium")?.catch(() => {});
  } catch {
    // Feedback only.
  }
}
