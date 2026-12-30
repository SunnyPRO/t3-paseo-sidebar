type Rgb = { r: number; g: number; b: number };

/** A hex or rgb() color. One that lets something through is taken as painted over `under`. */
export function parseColor(value: string, under?: string): Rgb | null {
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value.trim());
  let color: Rgb;
  let alpha = 1;
  if (hex) {
    const raw = hex[1]!;
    const full = raw.length < 6 ? raw.split("").map((c) => c + c).join("") : raw;
    const [r, g, b, a = 255] = full.match(/../g)!.map((pair) => parseInt(pair, 16)) as [number, number, number, number?];
    color = { r, g, b };
    alpha = a / 255;
  } else {
    const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+)(%?))?/i.exec(value.trim());
    if (!rgb) return null;
    color = { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]) };
    if (rgb[4]) alpha = Number(rgb[4]) / (rgb[5] ? 100 : 1);
  }
  const base = alpha < 1 && under ? parseColor(under) : null;
  return base ? blend(base, color, alpha) : color;
}

const blend = (a: Rgb, b: Rgb, amount: number): Rgb => ({ r: a.r + (b.r - a.r) * amount, g: a.g + (b.g - a.g) * amount, b: a.b + (b.b - a.b) * amount });

export const toHex = ({ r, g, b }: Rgb): string => `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

export function isLightColor(value: string): boolean {
  const rgb = parseColor(value);
  if (!rgb) return false;
  return (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000 > 140;
}

const toLinear = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const fromLinear = (c: number) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const linear = ({ r, g, b }: Rgb): Rgb => ({ r: toLinear(r), g: toLinear(g), b: toLinear(b) });
const luminance = ({ r, g, b }: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** The WCAG contrast of two solid hex colors, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [a, b].map((color) => luminance(linear(parseColor(color)!)) + 0.05) as [number, number];
  return Math.max(x, y) / Math.min(x, y);
}

/** `color` moved toward `goal` until it stands out from where it was by `ratio`. The same step as Paseo's `stepContrast`. */
export function step(color: string, goal: string, ratio: number): string {
  const [from, to] = [linear(parseColor(color)!), linear(parseColor(goal)!)];
  const [start, end] = [luminance(from), luminance(to)];
  if (start === end) return color;
  const target = end > start ? ratio * (start + 0.05) - 0.05 : (start + 0.05) / ratio - 0.05;
  const { r, g, b } = blend(from, to, Math.min(1, Math.max(0, (target - start) / (end - start))));
  return toHex({ r: fromLinear(r), g: fromLinear(g), b: fromLinear(b) });
}
