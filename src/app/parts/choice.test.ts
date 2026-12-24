import { describe, expect, it } from 'vitest';
import { REGISTRY } from '../registry/registry';
import { SEG_WIDTH, choiceAsMenu, segWidth } from './choice';

describe('選択の並びか、選択メニューか（P5b: 数とシートの幅）', () => {
  it('5個以上はメニュー、4個までで幅に入れば並び', () => {
    expect(choiceAsMenu(['上', '下'])).toBe(false);
    expect(choiceAsMenu(['5秒', '10秒', '60秒', 'なし'])).toBe(false);
    expect(choiceAsMenu(['1', '2', '3', '4', '5'])).toBe(true);
  });
  it('4個でも、幅に入らなければメニュー', () => {
    const eng = ['Google', 'Bing', 'DuckDuckGo', 'Yahoo!'];
    expect(segWidth(eng)).toBeGreaterThan(SEG_WIDTH);
    expect(choiceAsMenu(eng)).toBe(true);
  });
  it('短い文字のボタンは最小の幅 44px で数える', () => {
    expect(segWidth(['上', '下'])).toBe(88);
  });
  it('登録の設定でメニューになるもの（基準を変えたら、ここで変わる種類が分かる）', () => {
    const menus = Object.values(REGISTRY).flatMap(x => x.f.filter(f => f.t === 'sg' && !f.pick && choiceAsMenu(f.o ?? [])).map(f => x.id + '.' + f.k));
    expect(menus.sort()).toEqual(['agenda.lead', 'rain.loc', 'search.eng', 'sun.loc', 'weather.loc']);
  });
});
