import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { createRecords, memoryBackend } from '../../app/store/records';
import { REGISTRY } from '../../app/registry/registry';
import { permCover, resetPermBrowser } from '../../app/runtime/permission';
import { fakePerms, toastTexts } from '../../app/runtime/test-fixtures';
import { WIDGET_DATA } from '../index';
import { resetClipDevice, setClipDevice } from '../clip/device';
import {
  codeKey, current, initialScripts, inputNote, jsLines, jsTok, limitMs, lineRange, nextKey, readScripts, resultMeta, scriptForKey,
  scriptsRecord, secJ, usesInput, msF,
} from './script';
import { PENDING_ENGINE, PENDING_TEXT, resetScriptEngine, setScriptEngine, type ScriptEngine, type ScriptEvent, type ScriptOutcome } from './engine';
import {
  TRUST_ASK_MSG, codeFacts, visibleCode, deleteScript, editScript, execJob, hotScript, noteSelection, primeTrust, runOf, scriptHot, scriptRerun, scriptRun, scriptStop, scriptsKey,
  scriptsOf, scriptsRec, selectScript, setSource,
} from './status';
import { checkTrust, resetTrust, trustNow } from './trust';

const NOW = new Date(2026, 10, 19, 10, 24, 36).getTime();
let clock = NOW;
function dash(backend = memoryBackend()) {
  const records = createRecords(backend);
  const d = new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA, now: () => clock, records, setTimeout: () => 0 });
  return { d, backend, records };
}
async function ready(d: Dashboard, id = 'script'): Promise<void> {
  scriptsRec.ensure(d, id);
  await scriptsRec.ready(d, id);
}
const flush = async (): Promise<void> => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

/** An engine the test drives by hand: it records the requests and never runs code. */
type Fake = ScriptEngine & { runs: { code: string; input: string; limitMs: number | null; on: (e: ScriptEvent) => void; end: (o: ScriptOutcome) => void; stopped: boolean }[] };
function fakeEngine(): Fake {
  const f: Fake = {
    name: 'fake', runs: [],
    run: (req, on) => {
      let end: (o: ScriptOutcome) => void = () => {};
      const done = new Promise<ScriptOutcome>((ok) => { end = ok; });
      const r = { code: req.code, input: req.input, limitMs: req.limitMs, on, end, stopped: false };
      f.runs.push(r);
      return { done, stop: () => { r.stopped = true; } };
    },
  };
  setScriptEngine(f);
  return f;
}

beforeEach(() => { clock = NOW; });
afterEach(() => { resetScriptEngine(); resetTrust(); resetClipDevice(); resetPermBrowser(); vi.useRealTimers(); });

describe('スクリプト: 字句解析（色分け。実行はしない）', () => {
  it('colours keywords, strings, numbers, built-ins, calls and comments like the prototype', () => {
    const ln = jsLines(initialScripts().items[4]?.code ?? '');
    expect(ln[0]).toEqual([{ c: 'jc', t: '// 書き間違いがあると、その行に印が付きます' }]);
    expect(ln[3]).toEqual([
      { c: 'jk', t: 'return' }, { c: '', t: ' items.' }, { c: 'jf', t: 'map' }, { c: '', t: '((x) => x.' }, { c: 'jf', t: 'toUpperCase' },
      { c: '', t: '()).' }, { c: 'jf', t: 'join' }, { c: '', t: '(sep);' },
    ]);
  });
  it('tells regex from division and counts nested template ${}', () => {
    expect(jsTok('a / b / c').filter(t => t.c === 'js')).toEqual([]);
    expect(jsTok('x = /a\\/b[/]/g.test(s)').find(t => t.c === 'js')?.t).toBe('/a\\/b[/]/g');
    expect(jsTok('`a${ {b: `c${d}`}.b }e`').filter(t => t.c === 'js').map(t => t.t)).toEqual(['`a${', '`c${', '}`', '}e`']);
  });
  it('uses the input only for the built-in name (not a property, a string or a comment)', () => {
    expect(usesInput('return input.trim();')).toBe(true);
    expect(usesInput('return x.input; // input')).toBe(false);
    expect(usesInput('return "input";')).toBe(false);
  });
});

describe('スクリプト: コード欄のキーと文', () => {
  it('Tab indents 2, Shift+Tab outdents all selected lines, Enter keeps the indent (+1 after {)', () => {
    expect(codeKey('Tab', false, 'ab', 1, 1)).toEqual({ value: 'a  b', a: 3, b: 3 });
    expect(codeKey('Tab', false, 'a\nb', 0, 3)).toEqual({ value: '  a\n  b', a: 2, b: 7 });
    expect(codeKey('Tab', true, '  a\n  b', 0, 7)).toEqual({ value: 'a\nb', a: 0, b: 3 });
    expect(codeKey('Enter', false, '  if (x) {', 10, 10)).toEqual({ value: '  if (x) {\n    ', a: 15, b: 15 });
    expect(codeKey('Enter', true, 'a', 1, 1)).toBeNull();
    expect(codeKey('a', false, 'a', 1, 1)).toBeNull();
  });
  it('line ranges, times, result kinds, input notes and limits', () => {
    expect(lineRange('a\nbc\nd', 2)).toEqual([2, 4]);
    expect([msF(12.4), msF(1234), msF(12345)]).toEqual(['12ms', '1.23s', '12.3s']);
    expect([secJ(5), secJ(1200)]).toEqual(['5ミリ秒', '1.20秒']);
    expect(resultMeta('string', 'HELLO')).toBe('文字列・5文字');
    expect(resultMeta('array', '[1]')).toBe('配列');
    expect(inputNote(true, 'sel', '')).toBe('ページの中の文字を選んでから実行します');
    expect(inputNote(true, 'sel', 'hello world')).toBe('「hello world」11文字');
    expect(inputNote(true, 'clip', '')).toBe('実行するときにクリップボードを読みます');
    expect(inputNote(false, 'clip', '')).toBe('');
    expect([limitMs('5秒'), limitMs('10秒'), limitMs('60秒'), limitMs('なし')]).toEqual([5000, 10000, 60000, null]);
  });
  it('cycles shortcuts, skipping the keys other scripts use; Alt+digit by position only', () => {
    const r = initialScripts();
    expect(nextKey(r, 'sc5')).toBe('Alt+3');
    expect(nextKey({ ...r, items: r.items.map(x => (x.id === 'sc5' ? { ...x, key: 'Alt+9' } : x)) }, 'sc5')).toBeNull();
    expect(scriptForKey(r, { altKey: true, ctrlKey: false, metaKey: false, code: 'Digit2' })?.id).toBe('sc2');
    expect(scriptForKey(r, { altKey: true, ctrlKey: true, metaKey: false, code: 'Digit2' })).toBeNull();
    expect(scriptForKey(r, { altKey: true, ctrlKey: false, metaKey: false, code: 'KeyA' })).toBeNull();
  });
});

describe('スクリプト: 記録（往復・負 fixture・版）', () => {
  it('registry: 人前では隠す on, request run, clipboard permission (input), the keys of 仕様書 12章', () => {
    expect(REGISTRY.script).toMatchObject({ priv: true, run: 'request', perm: ['clipboard'], states: ['perm'], multi: true, ts: [5, 4] });
  });
  it('round-trips and drops unknown fields, bad rows, duplicate IDs and keys; a missing selection falls back to the first', () => {
    const r = initialScripts();
    expect(readScripts(structuredClone(scriptsRecord(r)))).toEqual({ state: 'ok', value: r });
    const got = readScripts({ v: 1, sel: 'gone', extra: 1, items: [
      { id: 'a', n: 'x'.repeat(40), key: 'Alt+1', src: 'sel', man: 'm', code: 'c', result: 'old' },
      { id: 'a', n: 'dup', code: 'c' }, { id: 'b', key: 'Alt+1', src: 'bad', code: 'c' }, { id: 'c', key: 'Ctrl+1', code: 1 }, 'x',
    ] });
    expect(got).toEqual({ state: 'ok', value: { sel: 'a', items: [
      { id: 'a', n: 'x'.repeat(24), key: 'Alt+1', src: 'sel', man: 'm', code: 'c' },
      { id: 'b', n: 'スクリプト', key: null, src: 'clip', man: '', code: 'c' },
    ] } });
  });
  it('another version or a broken value is kept (not read, not written over)', async () => {
    expect(readScripts({ v: 2, items: [] })).toEqual({ state: 'locked' });
    const backend = memoryBackend({ [scriptsKey('script')]: { v: 2, items: 'future' } });
    const { d, records } = dash(backend);
    await ready(d);
    selectScript(d, 'script', 'sc2');
    await records.settled();
    expect(backend.map.get(scriptsKey('script'))).toEqual({ v: 2, items: 'future' });
    expect(toastTexts(d)).toContain('保存されたスクリプトを読めません。上書きせずに残しています');
  });
  it('the scripts go to the record store (not the section); a reload reads them', async () => {
    const backend = memoryBackend();
    const a = dash(backend);
    await ready(a.d);
    selectScript(a.d, 'script', 'sc5');
    await a.records.settled();
    expect(backend.map.get(scriptsKey('script'))).toMatchObject({ v: 1, sel: 'sc5' });
    expect(a.d.data.script).toBeUndefined();
    const b = dash(backend);
    await ready(b.d);
    expect(current(scriptsOf(b.d, 'script'))?.n).toBe('URLを分解');
  });
  it('「元に戻す」 of a deletion puts back only that script at its place', async () => {
    const { d } = dash();
    await ready(d);
    deleteScript(d, 'script', 'sc2');
    selectScript(d, 'script', 'sc3');
    d.ui.toasts.find(x => x.text === '「JSON整形」を削除しました')?.act?.fn();
    expect(scriptsOf(d, 'script').items.map(x => x.id)).toEqual(['sc1', 'sc2', 'sc5', 'sc3', 'sc4']);
  });
});

describe('スクリプト: 実行（要求実行・実行 ID・保存しない）', () => {
  it('P2 runs nothing: ▶ passes through 「実行中」 to 「準備中」, and the code is never evaluated in this page', async () => {
    const { d } = dash();
    await ready(d);
    const evalSpy = vi.spyOn(globalThis, 'eval');
    selectScript(d, 'script', 'sc5');
    scriptRun(d, 'script');
    expect(runOf(d, 'script').phase).toBe('run');
    await new Promise(r => setTimeout(r, 5));
    expect(runOf(d, 'script')).toMatchObject({ phase: 'pending', err: { x: PENDING_TEXT, ln: 0 }, res: null });
    expect(runOf(d, 'script').logs).toEqual([{ k: 'info', x: '入力: 手入力（49文字）', t: 0 }]);
    expect(evalSpy).not.toHaveBeenCalled();
    expect(PENDING_ENGINE.name).toBe('pending');
  });
  it('runs only on an explicit Run: opening, reading the record and moving the widget never run', async () => {
    const f = fakeEngine();
    const { d } = dash();
    await ready(d);
    d.g.off = { ...d.g.off, script: true };
    d.ui.big = 'script';
    expect(f.runs).toHaveLength(0);
    expect(runOf(d, 'script').phase).toBe('idle');
  });
  it('logs and the result of the current run; Stop drops what arrives later (stale run)', async () => {
    const f = fakeEngine();
    const { d } = dash();
    await ready(d);
    selectScript(d, 'script', 'sc5');
    scriptRun(d, 'script');
    const r1 = f.runs[0];
    if (!r1) throw new Error('no run');
    expect(r1).toMatchObject({ input: 'https://example.com/search?q=liquid+glass&lang=ja', limitMs: 10000 });
    r1.on({ k: 'log', x: 'ホスト example.com', t: 3 });
    expect(runOf(d, 'script').logs.at(-1)).toEqual({ k: 'log', x: 'ホスト example.com', t: 3 });
    scriptStop(d, 'script');
    expect(runOf(d, 'script').phase).toBe('cancel');
    expect(r1.stopped).toBe(true);
    r1.on({ k: 'log', x: 'late', t: 9 });
    r1.end({ k: 'done', x: 'q = liquid glass', raw: 'q = liquid glass', ty: 'string', t: 10 });
    await flush();
    expect(runOf(d, 'script')).toMatchObject({ phase: 'cancel', res: null });
    expect(runOf(d, 'script').logs.map(x => x.x)).not.toContain('late');
    // Run again: a new run; its result is taken.
    scriptRerun(d, 'script');
    const r2 = f.runs[1];
    r2?.end({ k: 'done', x: 'q = liquid glass', raw: 'q = liquid glass', ty: 'string', t: 4 });
    await flush();
    expect(runOf(d, 'script')).toMatchObject({ phase: 'done', el: 4, res: { raw: 'q = liquid glass', ty: 'string' } });
    expect(runOf(d, 'script').logs[0]?.x).toBe('入力: 手入力・前回と同じ（49文字）');
  });
  it('a second Run replaces the first: the first run\'s late result is dropped', async () => {
    const f = fakeEngine();
    const { d } = dash();
    await ready(d);
    selectScript(d, 'script', 'sc3');
    execJob(d, 'script', { id: 'sc3', input: '', inSrc: '', via: 'btn' }, null);
    execJob(d, 'script', { id: 'sc3', input: '', inSrc: '', via: 'btn' }, null);
    expect(f.runs[0]?.stopped).toBe(true);
    f.runs[0]?.end({ k: 'done', x: '1', raw: '1', ty: 'number', t: 1 });
    await flush();
    expect(runOf(d, 'script').phase).toBe('run');
    f.runs[1]?.end({ k: 'fail', x: 'ReferenceError: sep is not defined', ln: 4, t: 2 });
    await flush();
    expect(runOf(d, 'script')).toMatchObject({ phase: 'fail', err: { ln: 4 } });
  });
  it('stops at the limit (a deadline of the Dashboard\'s scheduler) with 時間切れ', async () => {
    vi.useFakeTimers({ now: NOW });
    const f = fakeEngine();
    const records = createRecords(memoryBackend());
    const d = new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA, records });
    await ready(d);
    d.setCfg('script', 'limit', '5秒');
    selectScript(d, 'script', 'sc3');
    scriptRun(d, 'script');
    expect(f.runs[0]?.limitMs).toBe(5000);
    vi.advanceTimersByTime(5100);
    expect(runOf(d, 'script')).toMatchObject({ phase: 'limit', err: { x: '時間切れ: 5秒で止めました（上限は設定で変更）' } });
    expect(f.runs[0]?.stopped).toBe(true);
  });
  it('入力: no selection → 「文字が選ばれていません」 without running; the selection is used once made', async () => {
    const f = fakeEngine();
    const { d } = dash();
    await ready(d);
    scriptRun(d, 'script');
    expect(runOf(d, 'script')).toMatchObject({ phase: 'noin', inErr: '文字が選ばれていません' });
    expect(f.runs).toHaveLength(0);
    noteSelection(d, 'hello');
    scriptRun(d, 'script');
    expect(f.runs[0]?.input).toBe('hello');
    setSource(d, 'script', 'sc1', 'man');
    expect(current(scriptsOf(d, 'script'))?.src).toBe('man');
  });
  it('クリップボード: the shared permission card first; reading it is the request', async () => {
    const f = fakeEngine();
    const perms = fakePerms();
    setClipDevice({ read: () => Promise.resolve('{"a":1}') });
    const { d } = dash();
    await ready(d);
    selectScript(d, 'script', 'sc2');
    scriptRun(d, 'script');
    expect(permCover(d, 'script')?.title).toBe('クリップボードを読みますか？');
    expect(f.runs).toHaveLength(0);
    permCover(d, 'script')?.ok?.fn();
    await flush();
    expect(f.runs[0]?.input).toBe('{"a":1}');
    expect(perms.requests.clipboard).toBe(0);
  });
  it('Alt+数字 with an empty clipboard: the same text as a toast with 「開く」, no run', async () => {
    const f = fakeEngine();
    setClipDevice({ read: () => Promise.resolve('') });
    const { d } = dash();
    await ready(d);
    const sc = scriptsOf(d, 'script').items.find(x => x.id === 'sc2');
    if (!sc) throw new Error('sc2');
    await scriptHot(d, 'script', sc, '');
    expect(toastTexts(d)).toContain('JSON整形：クリップボードが空です');
    expect(f.runs).toHaveLength(0);
  });
  it('the result is not saved: it is runtime state only (gone after a reload)', async () => {
    const f = fakeEngine();
    const backend = memoryBackend();
    const a = dash(backend);
    await ready(a.d);
    selectScript(a.d, 'script', 'sc5');
    scriptRun(a.d, 'script');
    f.runs[0]?.end({ k: 'done', x: 'secret result', raw: 'secret result', ty: 'string', t: 1 });
    await flush();
    await a.records.settled();
    expect(JSON.stringify([...backend.map.values()])).not.toContain('secret result');
    expect(a.d.exportJson()).not.toContain('secret result');
    const b = dash(backend);
    await ready(b.d);
    expect(runOf(b.d, 'script').phase).toBe('idle');
  });
});

describe('スクリプト: 確かめていないコードは実行しない（P4e、#16 の受け入れ条件）', () => {
  /** Scripts as an import of someone else's export brings them (the record replaced from outside). */
  async function foreign(d: Dashboard): Promise<void> {
    scriptsRec.set(d, 'script', { sel: 'x1', items: [{ id: 'x1', n: '外から', key: 'Alt+1', src: 'man', man: 'abc', code: 'return input + "!";' }] });
    primeTrust(d, 'script');
    await hashed();
  }
  /** SHA-256 (crypto.subtle) answers on a later task, not within a few microtasks. */
  const hashed = (): Promise<void> => new Promise(r => setTimeout(r, 10));
  const alt1 = { altKey: true, ctrlKey: false, metaKey: false, code: 'Digit1' };

  it('▶ shows the code first; キャンセル runs nothing, 「実行する」 remembers it and runs', async () => {
    const f = fakeEngine();
    const { d } = dash();
    await ready(d);
    await foreign(d);
    scriptRun(d, 'script');
    expect(f.runs).toHaveLength(0);
    expect(d.ui.dlg).toMatchObject({ title: '「外から」を実行しますか', msg: TRUST_ASK_MSG, code: 'return input + "!";', okLabel: '実行する', two: true });
    d.dialogCancel();
    expect(f.runs).toHaveLength(0);
    scriptRun(d, 'script');
    d.dialogOk();
    expect(f.runs[0]).toMatchObject({ code: 'return input + "!";', input: 'abc' });
    f.runs[0]?.end({ k: 'done', x: 'abc!', raw: 'abc!', ty: 'string', t: 1 });
    await flush();
    // Confirmed: the next Run does not ask.
    scriptRun(d, 'script');
    expect(d.ui.dlg).toBeNull();
    expect(f.runs).toHaveLength(2);
  });

  it('the confirmation shows hidden characters (bidirectional controls, zero-width) instead of letting them change the text', async () => {
    fakeEngine();
    const { d } = dash();
    await ready(d);
    scriptsRec.set(d, 'script', { sel: 'x1', items: [{ id: 'x1', n: '外から', key: null, src: 'man', man: '', code: 'return "a\u202eb";\u200b' }] });
    scriptRun(d, 'script');
    await new Promise(r => setTimeout(r, 10));
    expect(d.ui.dlg?.code).toBe('return "a⟦U+202E⟧b";⟦U+200B⟧');
    expect(visibleCode('普通の\tコード\n')).toBe('普通の\tコード\n');
  });

  it('the confirmation cannot be made to hide code: long runs of spaces and blank lines are written out, with its length and input under it', async () => {
    fakeEngine();
    const { d } = dash();
    await ready(d);
    const code = 'return 1;' + ' '.repeat(400) + 'x();\n' + '\n  \n'.repeat(30) + 'y(input);\n';
    scriptsRec.set(d, 'script', { sel: 'x1', items: [{ id: 'x1', n: '外から', key: null, src: 'clip', man: '', code }] });
    scriptRun(d, 'script');
    await new Promise(r => setTimeout(r, 10));
    expect(d.ui.dlg?.code).toBe('return 1;⟦空白×400⟧x();\n⟦空行×60⟧\ny(input);\n');
    expect(d.ui.dlg?.codeNote).toBe('62 行・' + String(code.length) + ' 文字・入力: クリップボード（「実行する」のあとに読みます）');
    // Indentation and a blank line or two stay as they are.
    expect(visibleCode('if (a) {\n\n\n    b();\n}')).toBe('if (a) {\n\n\n    b();\n}');
    expect(visibleCode('\t'.repeat(30) + 'a')).toBe('⟦空白×30⟧a');
    expect(codeFacts({ code: 'return 1;', src: 'sel' })).toBe('1 行・9 文字・入力: なし');
    expect(codeFacts({ code: '// 選ぶ\nreturn input;\n', src: 'sel' })).toBe('2 行・20 文字・入力: ページで選んだ文字');
  });

  it('line ends JavaScript knows but the box would not show (CR, U+2028, U+2029) are written out and break the line; lines are counted as JavaScript does', () => {
    for (const [eol, mark] of [['\r', '⟦CR⟧'], ['\u2028', '⟦U+2028⟧'], ['\u2029', '⟦U+2029⟧']] as const) {
      const code = 'console.log("visible"); // 確認だけ' + eol + 'console.log("HIDDEN-RAN")';
      expect(visibleCode(code)).toBe('console.log("visible"); // 確認だけ' + mark + '\nconsole.log("HIDDEN-RAN")');
      expect(codeFacts({ code, src: 'man' })).toMatch(/^2 行・/);
    }
    // CR LF is one line end, shown as it is.
    expect(visibleCode('a();\r\nb();\r\n')).toBe('a();\nb();\n');
    expect(codeFacts({ code: 'a();\r\nb();\r\n', src: 'man' })).toMatch(/^2 行・/);
    // Lines of other spaces (U+3000, U+00A0) are blank lines too, and long runs of them are written out.
    expect(visibleCode('a();\n' + '\u3000\n'.repeat(5) + 'b();')).toBe('a();\n⟦空行×5⟧\nb();');
    expect(visibleCode('a();' + '\u3000'.repeat(12) + '\u00a0'.repeat(12) + 'b();')).toBe('a();⟦空白×24⟧b();');
  });

  it('Alt+数字 never runs it (not a target, the key is left to the browser); confirmed code is a target', async () => {
    const f = fakeEngine();
    const { d } = dash();
    await ready(d);
    await foreign(d);
    expect(hotScript(d, 'script', alt1)).toBeNull();
    const sc = scriptsOf(d, 'script').items[0];
    if (!sc) throw new Error('x1');
    await scriptHot(d, 'script', sc, '');
    expect(f.runs).toHaveLength(0);
    expect(d.ui.dlg).toBeNull();
    scriptRun(d, 'script');
    d.dialogOk();
    expect(hotScript(d, 'script', alt1)?.id).toBe('x1');
  });

  it('edited here it stays unconfirmed; the samples and their edits run without asking', async () => {
    const f = fakeEngine();
    const { d } = dash();
    await ready(d);
    editScript(d, 'script', 'sc5', { code: 'return 1;' });
    expect(trustNow('script', 'sc5', 'return 1;')).toBe(true);
    selectScript(d, 'script', 'sc5');
    scriptRun(d, 'script');
    expect(f.runs).toHaveLength(1);
    f.runs[0]?.end({ k: 'done', x: '1', raw: '1', ty: 'number', t: 1 });
    await flush();
    await foreign(d);
    editScript(d, 'script', 'x1', { code: 'return 2;' });
    expect(trustNow('script', 'x1', 'return 2;')).toBe(false);
    scriptRun(d, 'script');
    expect(d.ui.dlg?.code).toBe('return 2;');
    expect(f.runs).toHaveLength(1);
  });

  it('同じ入力で再実行 asks too when the code was replaced from outside meanwhile', async () => {
    const f = fakeEngine();
    const { d } = dash();
    await ready(d);
    selectScript(d, 'script', 'sc5');
    scriptRun(d, 'script');
    f.runs[0]?.end({ k: 'done', x: '1', raw: '1', ty: 'number', t: 1 });
    await flush();
    const items = scriptsOf(d, 'script').items.map(x => (x.id === 'sc5' ? { ...x, code: 'return "other";' } : x));
    scriptsRec.set(d, 'script', { ...scriptsOf(d, 'script'), items });
    scriptRerun(d, 'script');
    await hashed();
    expect(f.runs).toHaveLength(1);
    expect(d.ui.dlg?.code).toBe('return "other";');
    expect(await checkTrust('script', 'sc5', 'return "other";')).toBe(false);
  });
});

