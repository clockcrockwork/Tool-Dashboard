import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dashboard, type SaveResult } from './store';
import { memoryStore } from './persist';
import { REGISTRY, REGISTRY_ORDER } from '../registry/registry';
import {
  catalogGroups, deleteBoard, exportCopy, fieldCheck, importFromClipboard, foldKana, itemsOf, markSeen, matchWidget, parseBulkLinks, placeAt, presetMinimal,
  pushHistory, resetAll, selectOptions, setWidgetSize, shiftOrder, togglePin, toggleSection, sectionOpen, widgetDock,
} from './sheets';
import { githubToken, memoryTokenStore, readToken, saveToken, setTokenStore } from '../../widgets/github/token';

function make() {
  let t = Date.UTC(2026, 10, 19, 1, 24, 36);
  const d = new Dashboard({ store: memoryStore(), dataDefs: {}, now: () => (t += 1000), setTimeout: () => 0 });
  return d;
}

describe('foldKana / matchWidget (仕様書 2章「ウィジェットを探す」)', () => {
  it('ignores hiragana/katakana, full/half width and case', () => {
    expect(foldKana('トケイ')).toBe('とけい');
    expect(foldKana('ﾄｹｲ')).toBe('とけい');
    expect(foldKana('ＧｉｔＨｕｂ')).toBe('github');
    expect(foldKana('PR')).toBe('pr');
  });
  const clock = REGISTRY.clock;
  const github = REGISTRY.github;
  if (!clock || !github) throw new Error('registry');
  it('matches name, id, keywords and category', () => {
    expect(matchWidget(clock, 'トケイ')).toBe(true);
    expect(matchWidget(clock, 'CLOCK')).toBe(true);
    expect(matchWidget(clock, '時間')).toBe(true);
    expect(matchWidget(github, 'ｐｒ')).toBe(true);
    expect(matchWidget(github, 'ギットハブ')).toBe(true);
  });
  it('requires every space-separated word (full-width space too)', () => {
    expect(matchWidget(clock, 'とけい 時刻')).toBe(true);
    expect(matchWidget(clock, 'とけい　天気')).toBe(false);
    expect(matchWidget(clock, '   ')).toBe(true);
  });
});

describe('catalogGroups', () => {
  it('lists every widget in fixed category order when empty', () => {
    const g = catalogGroups('');
    expect(g.map(x => x.n)).toEqual(['時間', '予定と記録', '情報', '道具', 'ローカルAI', 'データ表示']);
    expect(g.flatMap(x => x.ids)).toEqual([...REGISTRY_ORDER]);
  });
  it('collapses into one 「検索結果」 group while searching', () => {
    const g = catalogGroups('カレンダー');
    expect(g).toHaveLength(1);
    expect(g[0]?.n).toBe('検索結果');
    expect(g[0]?.ids).toEqual(expect.arrayContaining(['month', 'week', 'agenda']));
  });
  it('returns nothing for no match', () => {
    expect(catalogGroups('zzzzqq')).toEqual([]);
  });
});

describe('pushHistory (最近の検索)', () => {
  it('keeps 5, newest first, without duplicates', () => {
    let h: string[] = [];
    for (const q of ['a', 'b', 'c', 'd', 'e', 'f', ' b ']) h = pushHistory(h, q);
    expect(h).toEqual(['b', 'f', 'e', 'd', 'c']);
    expect(pushHistory(h, '  ')).toEqual(h);
  });
});

describe('placement operations', () => {
  it('adds an unplaced widget to the target board at the end of the order', () => {
    const d = make();
    expect(d.g.off.calc).toBe(true);
    placeAt(d, 'calc', 'g0', true);
    expect(d.g.off.calc).toBeUndefined();
    expect(d.g.place.calc).toBe('g0');
    expect(d.g.order.at(-1)).toBe('calc');
    expect(d.ui.flash).toBe('calc');
    expect(d.ui.toasts.at(-1)?.text).toBe('電卓 を「ボード 1」に追加しました');
  });
  it('deleting a board unplaces its widgets and renumbers', () => {
    const d = make();
    const id = d.addBoard() ?? '';
    d.addBoard();
    placeAt(d, 'calc', id, true);
    deleteBoard(d, id);
    expect(d.g.groups.map(g => g.n)).toEqual(['ボード 1', 'ボード 2']);
    expect(d.g.off.calc).toBe(true);
  });
  it('minimal preset keeps only the starter set on board 1', () => {
    const d = make();
    placeAt(d, 'calc', 'g0', true);
    presetMinimal(d);
    expect(Object.keys(REGISTRY).filter(id => !d.g.off[id]).sort()).toEqual(['clock', 'links', 'memo', 'rain', 'search', 'todo', 'weather']);
  });
  it('size respects min/max and the lock', () => {
    const d = make();
    setWidgetSize(d, 'todo', 1, 1);
    expect(d.sizeOf('todo')).toEqual([2, 2]);
    setWidgetSize(d, 'todo', 3, 2);
    expect(d.sizeOf('todo')).toEqual([3, 2]);
    d.g.lockSz = { todo: true };
    setWidgetSize(d, 'todo', 4, 3);
    expect(d.sizeOf('todo')).toEqual([3, 2]);
  });
  it('shiftOrder swaps with the neighbour on the same board, skipping unplaced ones', () => {
    const d = make();
    const placed = d.g.order.filter(id => !d.g.off[id]);
    const a = placed[1] ?? '', b = placed[2] ?? '';
    shiftOrder(d, b, -1);
    const after = d.g.order.filter(id => !d.g.off[id]);
    expect(after.indexOf(b)).toBeLessThan(after.indexOf(a));
  });
  it('pins at the current position', () => {
    const d = make();
    togglePin(d, 'weather');
    const p = d.layout.value.pos.weather;
    expect(d.g.pins.weather).toEqual([0, p?.c, p?.r]);
    togglePin(d, 'weather');
    expect(d.g.pins.weather).toBeUndefined();
  });
});

describe('widgetDock (仕様書 4章「シートの出る位置」)', () => {
  it('docks opposite the widget when wide, above/below when narrow', () => {
    const d = make();
    d.env.width = 1440; d.env.height = 900;
    const p = d.layout.value.pos.clock;
    expect(p?.c).toBe(0);
    expect(widgetDock(d, 'clock')).toBe('right');
    expect(widgetDock(d, null)).toBe('right');
    d.env.width = 390; d.env.height = 844;
    expect(widgetDock(d, 'clock')).toBe('bottom');
  });
});

describe('fieldCheck (入力欄の補足とエラー)', () => {
  const now = new Date(2026, 10, 19, 10, 24, 36).getTime();
  it('checks the custom search URL', () => {
    expect(fieldCheck('search', 'url', '', now).hint).toContain('検索先');
    expect(fieldCheck('search', 'url', 'example.com', now).err).toContain('https://');
    expect(fieldCheck('search', 'url', 'https://x.jp/?q=', now).err).toContain('%s');
    expect(fieldCheck('search', 'url', 'https://x.jp/?q=%s', now)).toEqual({ hint: '%s のところに検索語が入ります' });
  });
  it('the custom search URL is checked by the same rule as the search itself (review 2026-12-05 #22)', () => {
    // Upper-case scheme: valid when searching, so valid here too.
    expect(fieldCheck('search', 'url', 'HTTPS://x.com/?q=%s', now).err).toBeUndefined();
    // %s in the host: invalid when searching (the search would silently go to Google), so an error here.
    expect(fieldCheck('search', 'url', 'https://%s.example.com', now).err).toContain('サイト名');
    expect(fieldCheck('search', 'url', 'https://x.com@%s/', now).err).toBeDefined();
    // %s as the port: the reason is where %s is, not the scheme (review 2026-12-06 #22).
    expect(fieldCheck('search', 'url', 'https://example.com:%s/', now).err).toContain('サイト名');
    expect(fieldCheck('search', 'url', 'https://example.com:8080/?q=%s', now).err).toBeUndefined();
  });
  it('checks tax rates', () => {
    expect(fieldCheck('tax', 'rates', '10, 8', now).hint).toBeDefined();
    expect(fieldCheck('tax', 'rates', '10, abc', now).err).toBeDefined();
    expect(fieldCheck('tax', 'rates', '1,2,3,4,5', now).err).toContain('4つまで');
  });
  it('describes countdown dates and alarm times', () => {
    expect(fieldCheck('countdown', 'date', '2026-12-31', now).hint).toBe('あと42日（12月31日）');
    expect(fieldCheck('countdown', 'date', '2026-11-19', now).hint).toBe('今日です（11月19日）');
    expect(fieldCheck('alarm', 'a1', '07:00', now).hint).toBe('毎日鳴ります。次は明日 7:00（オンのときだけ）');
    expect(fieldCheck('alarm', 'a2', '22:30', now).hint).toBe('毎日鳴ります。次は今日 22:30（オンのときだけ）');
    expect(fieldCheck('alarm', 'a1', '', now).err).toBeDefined();
  });
  it('checks the GitHub repository (P4c)', () => {
    expect(fieldCheck('github', 'repo', 'vuejs/core', now)).toEqual({ hint: 'GitHub の API から vuejs/core のプルリクエストを取ります' });
    expect(fieldCheck('github', 'repo', 'https://github.com/vuejs/core.git', now).hint).toContain('vuejs/core');
    expect(fieldCheck('github', 'repo', 'vuejs', now).err).toContain('owner/repo');
    expect(fieldCheck('github', 'repo', 'a/b/c', now).err).toBeDefined();
  });
  it('checks the RSS relay URL (P4d)', () => {
    expect(fieldCheck('rss', 'relay', '', now).hint).toContain('relay/');
    expect(fieldCheck('rss', 'relay', 'https://lgd-relay.me.workers.dev', now)).toEqual({ hint: '購読するフィードの URL を中継 lgd-relay.me.workers.dev に送り、中継がフィードを取ります' });
    expect(fieldCheck('rss', 'relay', 'http://localhost:8787', now).hint).toContain('localhost:8787');
    expect(fieldCheck('rss', 'relay', 'http://relay.example', now).err).toContain('https');
  });
});

describe('GitHub のトークンは端末にだけ (P4c)', () => {
  const TOKEN = 'github_pat_' + 'A1b2C3d4E5f6G7h8I9j0';
  afterEach(() => setTokenStore(memoryTokenStore()));
  it('is not in the export, nor in any saved section', async () => {
    const store = memoryStore();
    const d = new Dashboard({ store, dataDefs: {}, now: () => Date.UTC(2026, 11, 16, 1), setTimeout: () => 0 });
    setTokenStore(memoryTokenStore());
    d.setCfg('github', 'fd', 'GitHub');
    d.setCfg('github', 'repo', 'vuejs/core');
    saveToken(TOKEN);
    d.saveAllNow();
    const text = (await d.exportAll()).text;
    expect(text).toContain('vuejs/core');
    expect(text).not.toContain(TOKEN);
    expect(store.keys().length).toBeGreaterThan(0);
    for (const k of store.keys()) expect(store.get(k)).not.toContain(TOKEN);
  });
  it('「初期状態に戻す」 clears it (undo does not bring it back)', () => {
    const d = make();
    setTokenStore(memoryTokenStore());
    saveToken(TOKEN);
    expect(githubToken.has).toBe(true);
    resetAll(d);
    expect(readToken()).toBe('');
    expect(githubToken.has).toBe(false);
    d.undo();
    expect(readToken()).toBe('');
  });
});

describe('parseBulkLinks', () => {
  it('reads one URL per line with an optional name', () => {
    expect(parseBulkLinks('https://www.example.com 例\nnope\nhttps://a.jp')).toEqual([
      { url: 'https://www.example.com', label: '例' }, { url: 'https://a.jp', label: 'a.jp' },
    ]);
  });
  it('reads a bookmarks HTML export', () => {
    expect(parseBulkLinks('<DT><A HREF="https://b.jp/x" ADD_DATE="1">B</A>')).toEqual([{ url: 'https://b.jp/x', label: 'B' }]);
  });
});

describe('select options and misc', () => {
  it('home: board 1 is stored as empty', () => {
    const d = make();
    const id = d.addBoard();
    selectOptions(d, 'home')[1]?.tap();
    expect(d.g.gs.home).toBe(id);
    expect(selectOptions(d, 'home').map(o => o.on)).toEqual([false, true]);
    selectOptions(d, 'home')[0]?.tap();
    expect(d.g.gs.home).toBe('');
  });
  it('field options use the widget in the settings sheet', () => {
    const d = make();
    Object.assign(d.ui, { sel: 'search', panel: 'widget' });
    const o = selectOptions(d, 'f:eng');
    expect(o.map(x => x.n)).toEqual(['Google', 'Bing', 'DuckDuckGo', 'Yahoo!']);
    o[2]?.tap();
    expect(d.cfgOf('search', 'eng')).toBe('DuckDuckGo');
  });
  it('sunloc:<配置ID> reads and writes the place of that placement only (review #5)', () => {
    const d = make();
    const id2 = d.addInstance('sun');
    expect(id2).toBe('sun#2');
    if (!id2) return;
    const o2 = selectOptions(d, 'sunloc:' + id2);
    expect(o2.map(x => x.n)).toEqual(['東京', '大阪', '札幌', '福岡', '那覇', '現在地']);
    expect(o2.find(x => x.on)?.n).toBe('東京');
    o2.find(x => x.n === '那覇')?.tap();
    expect(d.cfgOf(id2, 'loc')).toBe('那覇');
    expect(d.cfgOf('sun', 'loc')).toBe('東京');
    expect(selectOptions(d, 'sunloc:sun').find(x => x.on)?.n).toBe('東京');
    selectOptions(d, 'sunloc:sun').find(x => x.n === '札幌')?.tap();
    expect(d.cfgOf('sun', 'loc')).toBe('札幌');
    expect(d.cfgOf(id2, 'loc')).toBe('那覇');
    expect(selectOptions(d, 'sunloc:' + id2).find(x => x.on)?.n).toBe('那覇');
  });
  it('sunloc without a sun placement has no options', () => {
    const d = make();
    expect(selectOptions(d, 'sunloc')).toEqual([]);
    expect(selectOptions(d, 'sunloc:clock')).toEqual([]);
  });
  it('collapsible sections default to look + layout', () => {
    const d = make();
    expect(sectionOpen(d, 'look')).toBe(true);
    expect(sectionOpen(d, 'ai')).toBe(false);
    toggleSection(d, 'look');
    toggleSection(d, 'ai');
    expect(d.g.dsO).toMatchObject({ look: false, layout: true, ai: true });
  });
  it('markSeen fills seenW', () => {
    const d = make();
    d.g.seenW = ['clock'];
    markSeen(d);
    expect(d.g.seenW).toHaveLength(Object.keys(REGISTRY).length);
  });
  it('items fall back to the prototype samples', () => {
    const d = make();
    expect(itemsOf(d, 'habit').map(x => x.label)).toEqual(['水を飲む', '読書', '運動', '早寝']);
  });
});

describe('書き出しの結果 (#4: 書けたことを確かめてから知らせる)', () => {
  const lastToast = (d: Dashboard) => d.ui.toasts.at(-1);
  afterEach(() => { vi.unstubAllGlobals(); });
  it('reports a copy and updates the last export date only after the clipboard accepted it', async () => {
    const d = make();
    let got = '';
    vi.stubGlobal('navigator', { clipboard: { writeText: (t: string) => { got = t; return Promise.resolve(); } } });
    expect(await exportCopy(d)).toBe(true);
    expect(JSON.parse(got)).toMatchObject({ format: 'lgd-dashboard', v: 1 });
    expect(lastToast(d)).toMatchObject({ text: '設定と記録をコピーしました', kind: 'ok' });
    expect(d.g.lastExp).toBeGreaterThan(0);
  });
  it('warns and keeps the date when the clipboard refuses or is missing', async () => {
    for (const nav of [{ clipboard: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) } }, { clipboard: undefined }, {}]) {
      const d = make();
      vi.stubGlobal('navigator', nav);
      expect(await exportCopy(d)).toBe(false);
      expect(lastToast(d)).toMatchObject({ kind: 'warn' });
      expect(lastToast(d)?.text).not.toContain('コピーしました');
      expect(d.g.lastExp).toBe(0);
    }
  });
  it('file: 「保存しました」 only when written, 「始めました」 for a download, nothing on cancel/failure', async () => {
    const cases: [SaveResult | 'throw' | 'none', string | null, boolean][] = [
      ['saved', '設定と記録をファイルに保存しました', true],
      ['started', 'ファイルの保存を始めました', true],
      ['cancel', null, false],
      ['fail', 'ファイルに保存できませんでした', false],
      ['throw', 'ファイルに保存できませんでした', false],
      ['none', 'ファイルに保存できませんでした', false],
    ];
    for (const [res, text, dated] of cases) {
      const d = make();
      let name = '';
      if (res !== 'none') d.onExport = (_json, filename) => { name = filename; if (res === 'throw') throw new Error('x'); return Promise.resolve(res); };
      const before = d.ui.toasts.length;
      await d.exportFile();
      if (res !== 'none') expect(name).toMatch(/^dashboard-\d{8}\.json$/);
      if (text) expect(lastToast(d)?.text).toBe(text); else expect(d.ui.toasts.length).toBe(before);
      expect(d.g.lastExp > 0).toBe(dated);
    }
  });
  it('import from the clipboard: a newer export is refused with its reason and nothing changes', async () => {
    const d = make();
    d.setG('acc', 3);
    vi.stubGlobal('navigator', { clipboard: { readText: () => Promise.resolve('{"format":"lgd-dashboard","v":999}') } });
    expect(await importFromClipboard(d)).toBe(false);
    expect(lastToast(d)).toMatchObject({ text: '新しい版で書き出したデータのため読み込めません', kind: 'warn' });
    expect(d.g.gs.acc).toBe(3);
  });
});
