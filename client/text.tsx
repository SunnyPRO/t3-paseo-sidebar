import { createContext, forwardRef, useContext, useEffect, type ReactNode } from "react";
import { Platform, Text as NativeText, TextInput as NativeTextInput, type TextInputProps, type TextProps } from "react-native";

import { ROUNDED_FONT } from "./rounded-font";
import { loadRoundedFont, ROUNDED_FAMILY } from "./web";

/** True while the rounded font is chosen. */
const RoundedFontContext = createContext(false);

export function RoundedFont({ on, children }: { on: boolean; children: ReactNode }) {
  useEffect(() => {
    if (on) loadRoundedFont(ROUNDED_FONT);
  }, [on]);
  return <RoundedFontContext.Provider value={on}>{children}</RoundedFontContext.Provider>;
}

// The rounded design of Apple's own system font where the app can use it, which on a Mac is only Safari;
// other browsers and the desktop apps get the bundled one. The Android app keeps its usual font.
const ROUNDED =
  Platform.OS === "ios"
    ? { fontFamily: "ui-rounded" }
    : Platform.OS === "web"
      ? { fontFamily: `ui-rounded, "SF Pro Rounded", "${ROUNDED_FAMILY}", Inter, system-ui, sans-serif` }
      : null;

/** React Native's text in the chosen font; a font in `style` wins. */
export const Text = forwardRef<NativeText, TextProps>(function Text({ style, ...props }, ref) {
  const rounded = useContext(RoundedFontContext);
  return <NativeText ref={ref} {...props} style={rounded && ROUNDED ? [ROUNDED, style] : style} />;
});

export const TextInput = forwardRef<NativeTextInput, TextInputProps>(function TextInput({ style, ...props }, ref) {
  const rounded = useContext(RoundedFontContext);
  return <NativeTextInput ref={ref} {...props} style={rounded && ROUNDED ? [ROUNDED, style] : style} />;
});
