// Stand-ins for the UI Paseo gives a plugin.
import { icons } from "lucide-react";
import type { ReactNode } from "react";
import { Pressable, Switch, Text, View } from "react-native";
import { providerIcons } from "../../client/provider-icons";

const Svg = ({ svg, size, color }: { svg: string; size: number; color?: string }) => (
  <span
    style={{ display: "inline-flex", width: size, height: size, color, flexShrink: 0 }}
    dangerouslySetInnerHTML={{ __html: svg.replace(/<svg([^>]*?)>/, (_all, attrs: string) => `<svg${attrs.replace(/\s(width|height)="[^"]*"/g, "")} width="${size}" height="${size}">`) }}
  />
);

export const missingIcons = new Set<string>();
export function Icon({ name, icon, size = 16, color }: { name?: string; icon?: string | { svg: string }; size?: number; color?: string }) {
  if (icon && typeof icon !== "string") return <Svg svg={icon.svg} size={size} color={color} />;
  const key = (name ?? icon) as keyof typeof icons;
  const Lucide = icons[key];
  if (!Lucide) {
    missingIcons.add(String(key));
    return null;
  }
  return <Lucide size={size} color={color} style={{ flexShrink: 0 }} />;
}
export function ProviderIcon({ provider, size = 16, color }: { provider: string; size?: number; color?: string }) {
  const icon = providerIcons[provider];
  return icon ? <Svg svg={icon.svg} size={size} color={color} /> : null;
}
export const ProjectIcon = () => <View testID="paseo-project-icon" />;
export const copied: string[] = [];
export const copyText = async (text: string) => void copied.push(text);

export const toasts: string[] = [];
const toast = {
  show: (message: string) => void toasts.push(message),
  error: (message: string) => void toasts.push(`error: ${message}`),
};
export const useToast = () => toast;

const ink = { color: "#a1a1aa", fontFamily: "Inter, sans-serif", fontSize: 13 };
const Box = ({ title, children }: { title?: string; children?: ReactNode }) => (
  <View style={{ gap: 8, padding: 8 }}>
    {title ? <Text style={[ink, { fontWeight: "600" }]}>{title}</Text> : null}
    {children}
  </View>
);
export const SettingsSection = Box;
export const SettingsCard = Box;
export const SettingsRow = ({ label }: { label: string }) => <Text style={ink}>{label}</Text>;
export const SettingsSwitch = ({ label, value, onValueChange }: { label: string; value: boolean; onValueChange: (value: boolean) => void }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
    <Text style={ink}>{label}</Text>
    <Switch accessibilityLabel={label} value={value} onValueChange={onValueChange} />
  </View>
);
export function SettingsSelect({ label, value, options, onValueChange }: { label: string; value: string; options: readonly { label: string; value: string }[]; onValueChange: (value: string) => void }) {
  return (
    <View accessibilityLabel={label} style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 12 }}>
      <Text style={ink}>{label}:</Text>
      {options.map((option) => (
        <Pressable key={option.value} accessibilityRole="button" onPress={() => onValueChange(option.value)}>
          <Text style={[ink, option.value === value ? { color: "#fff" } : null]}>{option.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
