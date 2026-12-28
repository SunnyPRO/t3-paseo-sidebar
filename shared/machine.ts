/** Paseo does not report a machine's type, so its icon is a guess from the name. */
export function machineIcon(label: string): "Laptop" | "Monitor" | "Server" {
  if (/book|laptop|thinkpad|xps/i.test(label)) return "Laptop";
  if (/^(win|desktop)-|imac|studio|desktop|workstation|\bpc\b/i.test(label)) return "Monitor";
  return "Server";
}
