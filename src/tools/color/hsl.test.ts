import { describe, expect, it } from 'vitest';
import { hexToRgb, hslToHex } from './hex';

describe('hslToHex (prototype hex(h, s, l))', () => {
  it('primary colours, greys and the picker default', () => {
    expect([hslToHex(0, 100, 50), hslToHex(120, 100, 50), hslToHex(240, 100, 50)]).toEqual(['#ff0000', '#00ff00', '#0000ff']);
    expect([hslToHex(0, 0, 0), hslToHex(77, 0, 100), hslToHex(0, 0, 50)]).toEqual(['#000000', '#ffffff', '#808080']);
    expect(hslToHex(205, 55, 52)).toBe('#4190c8');
    expect(hslToHex(360, 100, 50)).toBe(hslToHex(0, 100, 50));
  });
  it('clamps out-of-range values and round-trips through hexToRgb', () => {
    expect(hslToHex(-120, 150, -5)).toBe('#000000');
    expect(hexToRgb(hslToHex(205, 55, 52).toUpperCase())).toEqual({ hex: '#4190C8', r: 65, g: 144, b: 200 });
  });
});
