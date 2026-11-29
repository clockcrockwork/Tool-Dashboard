/** Pure browser/server-safe transformation: accepts exactly #RRGGBB. */
export type RgbColor = Readonly<{ hex: string; r: number; g: number; b: number }>;

export function hexToRgb(value: string): RgbColor {
  if (!/^#[0-9a-fA-F]{6}$/.test(value)) throw new Error('INVALID_HEX');
  const hex = value.toUpperCase();
  return {
    hex,
    r: Number.parseInt(hex.slice(1, 3), 16),
    g: Number.parseInt(hex.slice(3, 5), 16),
    b: Number.parseInt(hex.slice(5, 7), 16),
  };
}

/**
 * HSL (hue 0–360, saturation and lightness 0–100) to lowercase `#rrggbb` (prototype `hex(h, s, l)`, the colour picker).
 * Out-of-range values are clamped.
 */
export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.min(100, Math.max(0, s)) / 100;
  const lit = Math.min(100, Math.max(0, l)) / 100;
  const k = (n: number): number => (n + hue / 30) % 12;
  const a = sat * Math.min(lit, 1 - lit);
  const f = (n: number): number => lit - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}
