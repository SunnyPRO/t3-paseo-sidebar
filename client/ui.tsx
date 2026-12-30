import { statusIcons } from "./status-icons";
import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { Text } from "./text";
import { parseColor } from "../shared/color";
import { resolveT3Theme, withPalette } from "../shared/t3-theme";
import type { Corners, Preferences } from "../shared/preferences";

/** The theme with the chosen shape of corners, so that menus and sheets, which get the theme, follow it too. */
export type LookTheme = PluginTheme & { corners?: Corners };
export const withLook = (theme: PluginTheme, { palette, corners }: Pick<Preferences, "palette" | "corners">): LookTheme => {
  const colored = withPalette(theme, palette);
  return corners === "soft" ? colored : { ...colored, corners };
};

const RADIUS = { square: [0, 0], soft: [10, 6], round: [20, 14] } as const;

export function createUI(theme: LookTheme, compact: boolean) {
  const corners = theme.corners ?? "soft";
  const radius = RADIUS[corners][compact ? 0 : 1];
  const resolved = resolveT3Theme(theme);
  const p = resolved.palette;
  const light = resolved.appearance === "light";
  const sizes = theme.fontSize;
  const base = compact ? Math.max(15, sizes?.base ?? 14) : Math.max(13, sizes?.base ?? 14);
  const small = compact ? Math.max(13, sizes?.sm ?? 12) : Math.max(11, sizes?.sm ?? 12);
  const tiny = Math.max(10, small - 1);

  // Keep the familiar PluginTheme-shaped `c` for menus and older call sites, but paint it
  // with the resolved T3 Code sidebar roles instead of Paseo's generic surfaces.
  const c = {
    surface0: p.sidebar,
    surface1: p.surfaceOverlay,
    surface2: p.accentSurface,
    border: p.border,
    foreground: p.sidebarForeground,
    foregroundMuted: p.sidebarMutedForeground,
    accent: p.accent,
    accentForeground: p.accentForeground,
    statusSuccess: p.successForeground,
    statusWarning: p.warningForeground,
    statusDanger: p.errorForeground,
  } as const;

  return {
    c,
    p,
    appearance: resolved.appearance,
    themeId: resolved.id,
    themeName: resolved.name,
    t3Matched: resolved.matched,
    compact,
    light,
    hit: compact ? 40 : 28,
    smallHit: compact ? 36 : 24,
    // T3 Code's own sidebar states (sidebar-row-hover, row-active, row-selected, accent surface).
    hover: p.accentSurface,
    selected: p.accentSurface,
    pressed: p.accentSurface,
    rowHover: p.sidebarRowHover,
    rowActive: p.sidebarRowActive,
    rowSelected: p.sidebarRowSelected,
    menuBg: p.surfaceOverlay,
    menuHover: p.accentSurface,
    menuBorder: p.border,
    inputBg: p.secondary,
    scrim: light ? "rgba(20,22,26,0.28)" : "rgba(0,0,0,0.62)",
    cardShadow: light ? "rgba(0,0,0,0.14)" : "rgba(0,0,0,0.55)",
    font: {
      title: base,
      body: base,
      small,
      tiny,
    },
    line: {
      title: Math.round(base * 1.35),
      body: Math.round(base * 1.45),
      small: small + 4,
      tiny: tiny + 3,
    },
    corners,
    radius,
    /** For what sits inside or around something with `radius`. */
    innerRadius: Math.max(0, radius - 1),
    outerRadius: radius && radius + 2,
    /** This plugin's own themes are made to be read, so nothing in them is faded. */
    own: resolved.own,
  };
}

export type UI = ReturnType<typeof createUI>;

function alpha(hex: string, opacity: number): string {
  const rgb = parseColor(hex);
  if (!rgb) return hex;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${opacity})`;
}

export { alpha as withAlpha };

/** `data-*` attributes on web; React Native's types do not know the prop. */
export function webData(values: Record<string, string>): object {
  return Platform.OS === "web" ? { dataSet: values } : {};
}

/** A name for screen readers that also shows on hover on web. */
export function webTitle(label: string): object {
  return Platform.OS === "web"
    ? { accessibilityLabel: label, ref: (node: unknown) => (node as HTMLElement | null)?.setAttribute?.("title", label) }
    : { accessibilityLabel: label };
}

export function ActionButton({
  ui,
  label,
  icon,
  onPress,
  selected = false,
  disabled = false,
  tone = "muted",
  small = false,
  testID,
}: {
  ui: UI;
  label: string;
  icon: string;
  onPress: () => void;
  selected?: boolean;
  disabled?: boolean;
  tone?: "muted" | "normal" | "danger";
  small?: boolean;
  testID?: string;
}) {
  const [hover, setHover] = useState(false);
  const size = small ? ui.smallHit : ui.hit;
  const color =
    tone === "danger"
      ? ui.c.statusDanger
      : hover || selected || tone === "normal"
        ? ui.c.foreground
        : ui.c.foregroundMuted;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      onPress={(event) => {
        event?.stopPropagation?.();
        onPress();
      }}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: ui.innerRadius,
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.45 : pressed ? 0.62 : 1,
        backgroundColor: pressed
          ? ui.pressed
          : selected
            ? ui.selected
            : hover
              ? ui.hover
              : "transparent",
      })}
    >
      <Icon name={icon} size={ui.compact ? 20 : 16} color={color} />
    </Pressable>
  );
}

export function MenuItem({
  ui,
  icon,
  title,
  detail,
  hint,
  onPress,
  disabled = false,
  danger = false,
  selected = false,
  testID,
}: {
  ui: UI;
  icon?: string;
  title: string;
  detail?: string;
  hint?: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
  selected?: boolean;
  testID?: string;
}) {
  const [hover, setHover] = useState(false);
  const titleColor = disabled
    ? ui.c.foregroundMuted
    : danger
      ? ui.c.statusDanger
      : ui.c.foreground;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={hint ?? detail}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: ui.compact ? 44 : 32,
        paddingHorizontal: 8,
        paddingVertical: ui.compact ? 8 : 4,
        borderRadius: 5,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        opacity: disabled ? 0.5 : 1,
        backgroundColor: pressed
          ? ui.p.accentSurface
          : hover && !disabled
            ? ui.p.accentSurface
            : "transparent",
      })}
    >
      {icon ? (
        <Icon
          name={icon}
          size={ui.compact ? 18 : 16}
          color={disabled ? ui.p.secondaryLabel : danger ? ui.p.errorForeground : ui.p.sidebarMutedForeground}
        />
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={ui.compact ? undefined : 1}
          style={{
            color: titleColor,
            fontSize: ui.compact ? ui.font.body : Math.max(13, ui.font.body - 1),
            lineHeight: ui.compact ? ui.line.body : 18,
            fontWeight: selected ? "500" : "400",
          }}
        >
          {title}
        </Text>
        {hint ? (
          <Text
            numberOfLines={2}
            style={{
              color: ui.p.secondaryLabel,
              fontSize: Math.max(10, ui.font.tiny),
              lineHeight: ui.line.tiny,
              marginTop: 1,
            }}
          >
            {hint}
          </Text>
        ) : null}
      </View>
      {detail ? (
        <Text
          numberOfLines={1}
          style={{
            color: ui.p.secondaryLabel,
            fontSize: ui.font.small,
            lineHeight: ui.line.small,
            fontVariant: ["tabular-nums"],
          }}
        >
          {detail}
        </Text>
      ) : null}
      {selected ? <Icon name="Check" size={14} color={ui.p.sidebarForeground} /> : null}
    </Pressable>
  );
}

export function Divider({ color }: { color: string }) {
  return <View style={{ height: 1, backgroundColor: color, marginVertical: 4 }} />;
}

/** A host-style modal surface: centred on desktop, a bottom sheet on compact layouts. */
export function Sheet({
  visible,
  title,
  onClose,
  theme,
  compact,
  children,
  position,
  maxWidth = 460,
  testID,
}: {
  visible: boolean;
  title?: string;
  onClose: () => void;
  theme: PluginTheme;
  compact: boolean;
  children: ReactNode;
  /** Right-click coordinates for a desktop context menu. */
  position?: { x: number; y: number } | null;
  maxWidth?: number;
  testID?: string;
}) {
  const ui = createUI(theme, compact);
  useEffect(() => {
    if (!visible || Platform.OS !== "web" || typeof document === "undefined") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [visible, onClose]);

  if (!visible) return null;
  const anchored = !compact && Platform.OS === "web" && position;
  const anchorStyle: ViewStyle | null = anchored
    ? {
        position: "absolute",
        left: Math.max(8, Math.min(position.x, (typeof window !== "undefined" ? window.innerWidth : 1200) - maxWidth - 8)),
        top: Math.max(8, Math.min(position.y, (typeof window !== "undefined" ? window.innerHeight : 800) - 420)),
        width: maxWidth,
      }
    : null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: ui.scrim,
            justifyContent: compact ? "flex-end" : anchored ? "flex-start" : "center",
            alignItems: compact ? "stretch" : anchored ? "flex-start" : "center",
            padding: compact ? 0 : anchored ? 0 : 20,
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close menu"
            onPress={onClose}
            style={{ ...StyleSheetAbsoluteFillObject }}
          />
          <View
            testID={testID}
            accessibilityViewIsModal
            style={[
              {
                backgroundColor: ui.p.surfaceOverlay,
                borderColor: ui.p.border,
                borderWidth: 1,
                borderRadius: compact ? 16 : 8,
                overflow: "hidden",
                width: compact ? "100%" : maxWidth,
                maxHeight: compact ? "86%" : "78%",
                shadowColor: "#000",
                shadowOpacity: 0.24,
                shadowRadius: 20,
                shadowOffset: { width: 0, height: 8 },
                elevation: 12,
              },
              compact
                ? { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, paddingBottom: 10 }
                : anchored
                  ? anchorStyle
                  : null,
            ]}
          >
            {title ? (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  paddingHorizontal: compact ? 14 : 10,
                  paddingTop: compact ? 12 : 8,
                  paddingBottom: compact ? 6 : 6,
                  borderBottomWidth: 1,
                  borderBottomColor: ui.p.border,
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{
                    flex: 1,
                    color: ui.c.foreground,
                    fontSize: ui.font.body,
                    fontWeight: "600",
                  }}
                >
                  {title}
                </Text>
                <ActionButton ui={ui} label="Close" icon="X" onPress={onClose} small />
              </View>
            ) : null}
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ padding: compact ? 10 : 4 }}
            >
              {children}
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const StyleSheetAbsoluteFillObject: ViewStyle = {
  position: "absolute",
  left: 0,
  right: 0,
  top: 0,
  bottom: 0,
};

export function SectionHeader({
  ui,
  label,
  count,
  open,
  toggle,
  dropTarget = false,
  replied = false,
  pinned = 0,
  onPinned,
  testID,
}: {
  /** Chats that belong here too but list in Pinned; a press on their number leads there. */
  pinned?: number;
  onPinned?: () => void;
  /** A chat inside answered and went on working. */
  replied?: boolean;
  dropTarget?: boolean;
  ui: UI;
  label: string;
  count: number;
  open: boolean;
  toggle: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${count}${pinned > 0 ? `, and ${pinned} pinned` : ""}${replied ? ", new reply" : ""}`}
      accessibilityState={{ expanded: open }}
      aria-expanded={open}
      disabled={count === 0}
      onPress={toggle}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        height: ui.compact ? 36 : 32,
        paddingHorizontal: 8,
        borderRadius: ui.radius,
        backgroundColor: pressed ? ui.hover : "transparent",
      })}
    >
      {/* T3 Code's CollapsibleSectionHeader. A header with a count draws no rule. */}
      <Text
        numberOfLines={1}
        style={{
          color: dropTarget ? ui.p.infoForeground : ui.p.sidebarMutedForeground,
          fontSize: ui.font.small,
          lineHeight: ui.line.small,
          fontWeight: "500",
        }}
      >
        {label}
      </Text>
      <View style={{ flex: 1 }} />
      {replied ? (
        <View testID="t3-sidebar-replied" {...webTitle("A chat in here replied and went on working")}>
          <Icon icon={statusIcons(ui.p.sidebar).replied} size={14} color={ui.p.successForeground} />
        </View>
      ) : null}
      {pinned > 0 ? (
        <Pressable
          testID="t3-sidebar-working-pinned"
          accessibilityRole="button"
          accessibilityLabel={`${pinned} pinned and working. Scroll up to them`}
          onPress={onPinned}
          {...webTitle(`${pinned} more ${pinned === 1 ? "works" : "work"} in Pinned`)}
          style={({ pressed }) => ({ height: "100%", flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, opacity: pressed ? 0.6 : 1 })}
        >
          <Icon name="Pin" size={12} color={ui.p.infoForeground} />
          <Text style={{ color: ui.p.infoForeground, fontSize: ui.font.small, lineHeight: ui.line.small, fontVariant: ["tabular-nums"] }}>{pinned} pinned</Text>
        </Pressable>
      ) : null}
      <Text
        style={{
          color: ui.p.sidebarMutedForeground,
          fontSize: ui.font.small,
          lineHeight: ui.line.small,
          fontWeight: "400",
          fontVariant: ["tabular-nums"],
        }}
      >
        {count}
      </Text>
      {count > 0 ? (
        <View style={{ transform: [{ rotate: open ? "0deg" : "-90deg" }] }}>
          <Icon name="ChevronDown" size={12} color={ui.p.sidebarMutedForeground} />
        </View>
      ) : null}
    </Pressable>
  );
}

/** T3 Code names the inbox sections only while a chat is dragged. */
export function DragLabel({ ui, label, target }: { ui: UI; label: string; target: boolean }) {
  const color = target ? ui.p.infoForeground : ui.p.sidebarMutedForeground;
  return (
    <View style={{ height: 24, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 8 }}>
      <Text style={{ color, fontSize: ui.font.small, lineHeight: 16, fontWeight: "500" }}>{label}</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: color, opacity: target ? 0.5 : 0.3 }} />
    </View>
  );
}

export function PrimaryButton({
  ui,
  label,
  onPress,
  disabled = false,
  busy = false,
  danger = false,
}: {
  ui: UI;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  danger?: boolean;
}) {
  const [hover, setHover] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: ui.compact ? 44 : 32,
        borderRadius: ui.radius,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 12,
        backgroundColor: danger ? ui.p.error : ui.p.messageAction,
        opacity: disabled || busy ? 0.5 : pressed ? 0.82 : hover ? 0.93 : 1,
      })}
    >
      <Text
        style={{
          color: danger ? (ui.own ? ui.p.sidebar : "#ffffff") : ui.p.messageActionForeground,
          fontSize: ui.font.small,
          lineHeight: ui.line.small,
          fontWeight: "600",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function InlineError({ ui, message }: { ui: UI; message: string }) {
  if (!message) return null;
  return (
    <Text
      accessibilityRole="alert"
      style={{
        color: ui.c.statusDanger,
        fontSize: ui.font.small,
        lineHeight: ui.line.small,
        paddingHorizontal: 8,
        paddingVertical: 4,
      }}
    >
      {message}
    </Text>
  );
}

export const modalStyles = {
  field: (ui: UI): StyleProp<TextStyle> => ({
    color: ui.c.foreground,
    backgroundColor: ui.c.surface2,
    borderWidth: 1,
    borderColor: ui.c.border,
    borderRadius: Math.max(0, ui.radius - 2),
    paddingHorizontal: 10,
    paddingVertical: ui.compact ? 11 : 8,
    fontSize: ui.font.body,
    lineHeight: ui.line.body,
    minHeight: ui.compact ? 44 : 36,
  }),
  sectionLabel: (ui: UI): StyleProp<TextStyle> => ({
    color: ui.c.foregroundMuted,
    fontSize: ui.font.small,
    lineHeight: ui.line.small,
    fontWeight: "600",
    paddingHorizontal: 8,
    paddingTop: 6,
    paddingBottom: 4,
  }),
};
