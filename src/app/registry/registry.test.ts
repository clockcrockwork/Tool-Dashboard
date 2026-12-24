/**
 * 登録の残り項目 (実装ガイド 4章「登録の項目」, review #6): priv / states / refresh / keys / lazy / store, and the rules that
 * keep later registrations consistent with the frame (net, perm → states) and the shell keys.
 */
import { describe, expect, it } from 'vitest';
import { OVERLAY_STATES, PRIV_DEFAULT, REGISTRY, RUN_CLASS, STARTER, buildRegistry, type WidgetDef } from './registry';
import { WIDGET_HELP } from './help';
import { storeOf } from './store-ref';
import { WIDGETS, WIDGET_DATA, WIDGET_RUNNERS } from '../../widgets';
import { Dashboard, veilSetting } from '../store/store';
import { memoryStore, widgetKey } from '../store/persist';

const defs = Object.values(REGISTRY);
const def = (id: string): WidgetDef => {
  const r = REGISTRY[id];
  if (!r) throw new Error('missing ' + id);
  return r;
};

describe('priv (人前では隠すの既定、仕様書 3章)', () => {
  it('is on exactly for the kinds listed in the spec', () => {
    expect([...PRIV_DEFAULT].sort()).toEqual(['agenda', 'chat', 'clip', 'memo', 'script', 'share', 'sketch', 'table', 'timelog', 'todo', 'translate']);
    for (const r of defs) expect(r.priv, r.id).toBe(PRIV_DEFAULT.includes(r.id));
  });
  it('is not derived from vd (a fixture where they differ)', () => {
    const inputFirstNotPrivate = { ...def('memo'), vd: true, priv: false };
    const privateNotInputFirst = { ...def('weather'), vd: false, priv: true };
    expect(veilSetting(undefined, inputFirstNotPrivate)).toBe(false);
    expect(veilSetting({}, privateNotInputFirst)).toBe(true);
    // The placement's own setting wins over the default either way.
    expect(veilSetting({ veil: true }, inputFirstNotPrivate)).toBe(true);
    expect(veilSetting({ veil: false }, privateNotInputFirst)).toBe(false);
  });
  it('drives the dashboard: veilOf / veiled follow priv, the setting, 「中身を隠す」 and 「表示する」', () => {
    const d = new Dashboard({ store: memoryStore(), dataDefs: {} });
    expect(d.veilOf('memo')).toBe(true);
    expect(d.veilOf('weather')).toBe(false);
    expect(d.veiled('memo')).toBe(false);
    d.setG('veil', true);
    expect(d.veiled('memo')).toBe(true);
    expect(d.frameClass('memo')).toContain('veil');
    d.ui.peek = { memo: true };
    expect(d.veiled('memo')).toBe(false);
    d.setCfg('weather', 'veil', true);
    expect(d.veiled('weather')).toBe(true);
  });
});

describe('states / net / perm (共通枠が登録から出すもの)', () => {
  it('external-data kinds with the 5 states are the ones the prototype has (天気・GitHub PR・RSS), and 傘 from P4b', () => {
    const overlay = defs.filter(r => r.states.some(s => OVERLAY_STATES.includes(s))).map(r => r.id).sort();
    // P4b: 傘も Open-Meteo から取るので、取得中・失敗を出す（docs/lgd/p4.md「P4b 天気・傘」）.
    expect(overlay).toEqual(['github', 'rain', 'rss', 'weather']);
    for (const id of overlay) expect(def(id).states).toEqual(expect.arrayContaining(['load', 'stale', 'empty', 'err']));
  });
  it('net: data kinds can show old content; kinds with permissions can wait for one; nothing else claims them', () => {
    for (const r of defs) {
      expect(r.states.includes('old'), r.id).toBe(r.net === 'data');
      expect(r.states.includes('perm'), r.id).toBe(r.perm.length > 0);
    }
  });
  it('the network mark is for net: data only (dl / own show their own state)', () => {
    expect(defs.filter(r => r.net === 'data').map(r => r.id).sort()).toEqual(['github', 'rain', 'rss', 'today', 'weather']);
    expect(def('chat').net).toBe('dl');
    expect(def('share').net).toBe('own');
  });
});

describe('help (その他メニューの「使い方」、P5b)', () => {
  it('every kind has 1–2 sentences, and nothing else is listed', () => {
    expect(Object.keys(WIDGET_HELP).sort()).toEqual(Object.keys(REGISTRY).sort());
    for (const x of defs) {
      expect(x.help, x.id).toMatch(/^[^。]+。([^。]+。)?$/);
      expect(x.help.length, x.id).toBeLessThanOrEqual(90);
    }
  });
  it('kinds that show a sample at first say so (見本を本物に見せない、rules.md 4章)', () => {
    for (const k of ['weather', 'rain', 'github', 'rss', 'bar', 'line', 'pie', 'heat', 'music', 'gantt', 'today', 'slides', 'toast']) expect(def(k).help, k).toContain('見本');
  });
});

describe('refresh / keys / lazy / icon / share', () => {
  it('every refresh happens only while shown (仕様書 3章「段階表示」)', () => {
    for (const r of defs) if (r.refresh) expect(r.refresh.visible, r.id).toBe(true);
    expect(def('clock').refresh).toEqual({ every: 1, visible: true });
    expect(def('weather').refresh).toEqual({ every: 30 * 60, visible: true });
    expect(def('rss').refresh).toEqual({ every: 30 * 60, visible: true });
    expect(def('todo').refresh).toBeUndefined();
  });
  it('keys are written as key names and never take a shell key outside the widget without being listed', () => {
    const NAME = /^((Mod|Alt|Shift)\+)*(Tab|Enter|Escape|Arrow(Up|Down|Left|Right)|Page(Up|Down)|Home|End|Digit1-9)$/;
    for (const r of defs) for (const k of r.keys) expect(k, r.id).toMatch(NAME);
    expect(def('table').keys).toContain('Escape');
    expect(def('script').keys).toContain('Mod+Enter');
    // 仕様書 4章「数のステッパー」: PageUp/PageDown で10段（カウンターの数の欄）.
    expect(def('counter').keys).toEqual(['PageUp', 'PageDown']);
  });
  it('no implemented kind is lazy (the first 7 keep rendering as before)', () => {
    for (const id of STARTER) expect(def(id).lazy, id).toBe(false);
  });
  it('icon stays undefined until decided (実装ガイド 7.6)', () => {
    for (const r of defs) expect(r.icon).toBeUndefined();
  });
  it('share: only the kinds that keep their record in their own section, and only those that can be placed more than once (P3e)', () => {
    expect(defs.filter(r => r.share).map(r => r.id).sort()).toEqual(['counter', 'habit', 'links', 'memo']);
    for (const r of defs) if (r.share) expect(r.multi).toBe(true);
  });
  it('the year only changes the countdown default', () => {
    const a = buildRegistry(2026), b = buildRegistry(2027);
    expect(Object.keys(a)).toEqual(Object.keys(b));
    expect(a.countdown?.f.find(f => f.k === 'date')?.d).toBe('2026-12-31');
  });
});

describe('store (WIDGET_DATA から引く)', () => {
  it('names each kind\'s record by the placement section and its version, from WIDGET_DATA only', () => {
    for (const r of defs) {
      const s = storeOf(r.id);
      const dd = WIDGET_DATA[r.id];
      if (!dd) { expect(s, r.id).toBeUndefined(); continue; }
      expect(s?.version).toBe(dd.version);
      expect(s?.section('links#2')).toBe(widgetKey('links#2'));
    }
    expect(storeOf('todo')?.section('todo')).toBe('lgd.v1:w:todo');
    expect(storeOf('clock')).toBeUndefined();
  });
  it('records and views are registered kinds', () => {
    for (const k of Object.keys(WIDGET_DATA)) expect(REGISTRY[k], k).toBeDefined();
    for (const k of Object.keys(WIDGETS)) expect(REGISTRY[k], k).toBeDefined();
  });
});

describe('prototype-only settings (実装ガイド 付録「確認用の機能」)', () => {
  it('only 傘の「サンプル」 is marked dev (hidden from the settings sheet in production builds)', () => {
    const dev = defs.flatMap(r => r.f.filter(f => f.dev).map(f => r.id + '.' + f.k));
    expect(dev).toEqual(['rain.demo']);
  });
});

describe('run (実行の寿命と開始の条件、p2a-followup.md 1章)', () => {
  it('every kind has a class; the non-passive ones are those of the follow-up table and the spec', () => {
    // 「46種」 in the documents; the registry has 51 entries (including the 6 data-display parts). Every one has a class.
    expect(defs).toHaveLength(51);
    const by = (life: string): string[] => defs.filter(r => r.run === life).map(r => r.id).sort();
    expect(by('continuous')).toEqual(['mixer', 'music', 'pomo', 'recorder', 'stopwatch']);
    expect(by('watch')).toEqual(['agenda', 'alarm', 'countdown', 'share']);
    expect(by('request')).toEqual(['chat', 'imgconv', 'script', 'translate']);
    expect(by('none')).toHaveLength(defs.length - 13);
    for (const r of defs) expect(Object.keys(RUN_CLASS), r.id).toContain(r.run);
  });
  it('display updates stay in refresh: 表示更新 kinds are passive runs with a refresh; pomo and countdown combine both', () => {
    for (const id of ['clock', 'world', 'weather', 'rain', 'rss', 'github', 'gantt', 'today', 'punch', 'timelog']) {
      expect(def(id).run, id).toBe('none');
      expect(def(id).refresh, id).toBeDefined();
    }
    expect(def('pomo').run).toBe('continuous');
    expect(def('pomo').refresh).toEqual({ every: 1, visible: true });
    // カウントダウン: 残り日数の描き直しは refresh、当日の知らせ（利用者の決定 2026-11-29）は watch.
    expect(def('countdown').run).toBe('watch');
    expect(def('countdown').refresh).toEqual({ every: 60, visible: true });
    for (const id of ['todo', 'memo', 'links']) { expect(def(id).run).toBe('none'); expect(def(id).refresh).toBeUndefined(); }
  });
  it('handlers of the runtime exist only for kinds that wait for a deadline or an event (受け渡しの未読・帯), and match their class', () => {
    expect(Object.keys(WIDGET_RUNNERS).sort()).toEqual(['agenda', 'alarm', 'chat', 'countdown', 'pomo', 'share']);
    // AIチャット（要求実行）の handler は「会話を保存」がオフになったときの後始末だけ（実行はしない。レビュー 2026-12-04 #29）.
    for (const k of Object.keys(WIDGET_RUNNERS)) expect(k === 'chat' ? ['request'] : ['continuous', 'watch'], k).toContain(def(k).run);
    // The stopwatch is computed from its start time: no handler.
    expect(WIDGET_RUNNERS.stopwatch).toBeUndefined();
  });
});

describe('許可のお願い（共通の枠）と states', () => {
  it('every kind with perm notify can wait for the permission (states perm), and has the open-only sentence', () => {
    const notifying = defs.filter(r => r.perm.includes('notify'));
    expect(notifying.map(r => r.id).sort()).toEqual(['agenda', 'alarm', 'countdown', 'habit', 'pomo']);
    for (const r of notifying) expect(r.states, r.id).toContain('perm');
  });
  it('カウントダウン（利用者の決定 2026-11-29）: perm notify・states perm・「当日に通知」の設定', () => {
    expect(def('countdown').perm).toEqual(['notify']);
    expect(def('countdown').states).toEqual(['perm']);
    expect(def('countdown').f.find(f => f.k === 'notify')).toEqual({ k: 'notify', t: 'tg', l: '当日に通知', d: true });
  });
  it('mic / geo / clipboard too: the kinds that can show the request are the ones with states perm (permission.test.ts asks each)', () => {
    const by = (p: string): string[] => defs.filter(r => r.perm.some(x => x === p)).map(r => r.id).sort();
    expect(by('mic')).toEqual(['recorder']);
    expect(by('geo')).toEqual(['rain', 'sun', 'weather']);
    expect(by('clipboard')).toEqual(['clip', 'script', 'share']);
    for (const p of ['mic', 'geo', 'clipboard']) for (const id of by(p)) expect(def(id).states, id).toContain('perm');
  });
});

describe('settings tied to another setting / naming a placement (P4a)', () => {
  it('`on` names an earlier choice field of the same kind and only values it can take; `pick` names a registered kind', () => {
    for (const [kind, def] of Object.entries(REGISTRY)) {
      def.f.forEach((f, i) => {
        if (f.on) {
          const base = def.f.slice(0, i).find(x => x.k === f.on?.[0]);
          expect(base?.t, kind + '.' + f.k).toBe('sg');
          for (const v of f.on[1]) expect(base?.o, kind + '.' + f.k).toContain(v);
        }
        if (f.pick) {
          expect(f.t, kind + '.' + f.k).toBe('sg');
          expect(f.o, kind + '.' + f.k).toBeUndefined();
          expect(REGISTRY[f.pick], kind + '.' + f.k).toBeDefined();
        }
      });
    }
  });
  it('the charts start from the sample (the prototype look), the donut from the TODO', () => {
    for (const k of ['bar', 'line', 'pie', 'heat']) expect(REGISTRY[k]?.f.find(f => f.k === 'fd')?.d).toBe('見本');
    expect(REGISTRY.donut?.f.find(f => f.k === 'fd')?.d).toBe('TODO');
  });
});
