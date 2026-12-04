import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { REGISTRY } from '../../app/registry/registry';
import { runtimeOf } from '../../app/runtime/runtime';
import { reloadStops } from '../../app/store/overlays';
import { toastTexts } from '../../app/runtime/test-fixtures';
import { WIDGET_DATA } from '../index';
import { resetClipDevice, setClipDevice } from '../clip/device';
import type { MemoData } from '../memo/data';
import { NO_ENGINE_TEXT, resetAiEngine } from '../localai/engine';
import { AI_DEFAULTS } from '../localai/localai';
import { aiOf, aiPhase, aiPrepare } from '../localai/status';
import { fakeAi, flush } from '../localai/test-engine';
import { translateData } from './data';
import { TR_SAMPLE_IN, swap, trSource } from './translate';
import { setInput, trClear, trGenerating, trGo, trInput, trPaste, trRun, trRunOf, trStop, trSwap, trToMemo } from './status';

const NOW = new Date(2026, 10, 19, 10, 24, 36).getTime();
const dash = (store = memoryStore()): Dashboard => new Dashboard({ store, dataDefs: WIDGET_DATA, now: () => NOW, setTimeout: () => 0 });
/** A Dashboard whose model is ready (fake engine). */
async function readyDash() {
  const f = fakeAi();
  const d = dash();
  aiPrepare(d);
  f.preps[0]?.end({ k: 'ready' });
  await flush();
  return { f, d };
}

afterEach(() => { resetAiEngine(); resetClipDevice(); vi.useRealTimers(); });

describe('翻訳: 計算と記録', () => {
  it('入れ替え: 言語の組と、入力と訳文を同時に入れ替える（自動は日本語として）', () => {
    expect(swap({ from: '自動', to: '英語' }, 'こんにちは', '')).toEqual({ from: '英語', to: '日本語', input: 'こんにちは', out: '' });
    expect(swap({ from: '日本語', to: '英語' }, 'こんにちは', 'Hello')).toEqual({ from: '英語', to: '日本語', input: 'Hello', out: 'こんにちは' });
    expect(trSource('  a  ')).toBe('a');
    expect(trSource('x'.repeat(5000))).toHaveLength(4000);
  });
  it('registry: 人前では隠す on, request run, n:dl, Ctrl/⌘+Enter', () => {
    expect(REGISTRY.translate).toMatchObject({ priv: true, run: 'request', net: 'dl', multi: false, keys: ['Mod+Enter', 'Escape'] });
  });
  it('the record is only the language pair: unknown fields and bad languages are dropped (round trip)', () => {
    expect(translateData.initial(NOW)).toEqual({ from: '自動', to: '英語' });
    expect(translateData.sanitize({ from: '韓国語', to: '自動', trIn: 'secret', out: 'x' }, NOW)).toEqual({ from: '韓国語', to: '英語' });
    expect(translateData.sanitize('x', NOW)).toBeNull();
    const d = dash();
    d.setData('translate', { from: 'ドイツ語', to: '日本語' });
    const e = dash();
    expect(e.importJson(d.exportJson())).toEqual({ ok: true });
    expect(e.dataOf('translate')).toEqual({ from: 'ドイツ語', to: '日本語' });
  });
});

describe('翻訳: 実行（要求実行・実行 ID・保存しない）', () => {
  it('P2: no engine — 「翻訳」 ends at once (no waiting, no run in the reload list), says why, shows no sample translation', () => {
    const d = dash();
    expect(trRun(d, 'translate')).toBe(0);
    expect(trRunOf(d, 'translate')).toMatchObject({ phase: 'noengine', out: '', wait: false });
    expect(reloadStops(d)).toEqual([]);
    expect(toastTexts(d)).toContain(NO_ENGINE_TEXT);
    expect(aiPhase(d)).toBe('idle');
  });
  it('runs only on an explicit Run (an empty input does nothing; opening and moving never run)', async () => {
    const { f, d } = await readyDash();
    d.ui.big = 'translate';
    d.g.off = { ...d.g.off, translate: true };
    expect(f.gens).toHaveLength(0);
    setInput(d, 'translate', '   ');
    expect(trRun(d, 'translate')).toBe(0);
    expect(f.gens).toHaveLength(0);
  });
  it('streams the text of the current run; 止める keeps what was there and drops what comes later', async () => {
    const { f, d } = await readyDash();
    d.setCfg('translate', 'tone', '丁寧');
    trRun(d, 'translate');
    const g = f.gens[0];
    if (!g) throw new Error('no generation');
    expect(g.req).toMatchObject({ task: 'translate', text: TR_SAMPLE_IN, from: '自動', to: '英語', tone: '丁寧' });
    g.on('Tomorrow\'s');
    expect(trRunOf(d, 'translate').out).toBe('Tomorrow\'s');
    expect(trGenerating(d, 'translate')).toBe(true);
    trGo(d, 'translate');
    expect(g.stopped).toBe(true);
    expect(trRunOf(d, 'translate')).toMatchObject({ phase: 'cancel', out: 'Tomorrow\'s' });
    g.on('Tomorrow\'s meeting');
    g.end({ k: 'done', x: 'Tomorrow\'s meeting has been moved.' });
    await flush();
    expect(trRunOf(d, 'translate')).toMatchObject({ phase: 'cancel', out: 'Tomorrow\'s' });
    expect(aiOf(d).gen).toBeNull();
  });
  it('a new Run replaces the old one (its late result is dropped); the result of the current run is taken', async () => {
    const { f, d } = await readyDash();
    trRun(d, 'translate');
    trStop(d, 'translate');
    setInput(d, 'translate', 'こんにちは');
    trRun(d, 'translate');
    f.gens[0]?.end({ k: 'done', x: 'old' });
    await flush();
    expect(trRunOf(d, 'translate').phase).toBe('run');
    f.gens[1]?.end({ k: 'done', x: 'Hello' });
    await flush();
    expect(trRunOf(d, 'translate')).toMatchObject({ phase: 'done', out: 'Hello' });
  });
  it('未準備: the Run waits for the model, then translates (仕様書 8章)', async () => {
    const f = fakeAi();
    const d = dash();
    trRun(d, 'translate');
    expect(f.gens).toHaveLength(0);
    expect(trRunOf(d, 'translate')).toMatchObject({ phase: 'run', wait: true, label: 'ローカルAI' });
    expect(reloadStops(d)).toEqual(['ローカルAI']);
    f.preps[0]?.on({ k: 'dl', got: 0.3, total: 1 });
    expect(trRunOf(d, 'translate')).toMatchObject({ phase: 'run', wait: true });
    f.preps[0]?.end({ k: 'ready' });
    await flush();
    expect(f.gens).toHaveLength(1);
    expect(trRunOf(d, 'translate').wait).toBe(false);
  });
  it('stops at the limit (a deadline of the Dashboard\'s scheduler) and keeps the text so far', async () => {
    vi.useFakeTimers({ now: NOW });
    const f = fakeAi();
    const d = new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA });
    aiPrepare(d);
    f.preps[0]?.end({ k: 'ready' });
    await flush();
    trRun(d, 'translate');
    f.gens[0]?.on('Tomorrow');
    vi.advanceTimersByTime(AI_DEFAULTS.genLimitMs + 100);
    expect(trRunOf(d, 'translate')).toMatchObject({ phase: 'limit', out: 'Tomorrow' });
    expect(f.gens[0]?.stopped).toBe(true);
  });
  it('another placement generating: 翻訳 does not start (one at a time)', async () => {
    const { f, d } = await readyDash();
    aiOf(d).gen = 'chat';
    expect(trRun(d, 'translate')).toBe(0);
    expect(f.gens).toHaveLength(0);
  });
  it('the input and the translation are not saved (section bytes, export); a reload starts from the prototype\'s text', async () => {
    const { f, d } = await readyDash();
    setInput(d, 'translate', '秘密の文章');
    trRun(d, 'translate');
    f.gens[0]?.end({ k: 'done', x: 'secret sentence' });
    await flush();
    await nextTick();
    const text = d.exportJson();
    expect(text).not.toContain('秘密の文章');
    expect(text).not.toContain('secret sentence');
    expect(runtimeOf(d).state('translate', null)).not.toBeNull();
    const e = dash();
    expect(trInput.get(e, 'translate')).toBe(TR_SAMPLE_IN);
  });
});

describe('翻訳: 帯の操作', () => {
  it('入れ替え swaps the stored pair and the texts; 入力を消す clears both', async () => {
    const { f, d } = await readyDash();
    d.setData('translate', { from: '日本語', to: '英語' });
    trRun(d, 'translate');
    f.gens[0]?.end({ k: 'done', x: 'Hello' });
    await flush();
    trSwap(d, 'translate');
    expect(d.dataOf('translate')).toEqual({ from: '英語', to: '日本語' });
    expect(trInput.get(d, 'translate')).toBe('Hello');
    expect(trRunOf(d, 'translate').out).toBe(TR_SAMPLE_IN);
    trClear(d, 'translate');
    expect(trInput.get(d, 'translate')).toBe('');
    expect(trRunOf(d, 'translate').out).toBe('');
  });
  it('貼り付け puts the clipboard text in (at most 4000) and clears the translation; an empty clipboard is told', async () => {
    const d = dash();
    setClipDevice({ read: () => Promise.resolve('x'.repeat(4100)) });
    await trPaste(d, 'translate');
    expect(trInput.get(d, 'translate')).toHaveLength(4000);
    setClipDevice({ read: () => Promise.reject(new Error('denied')) });
    await trPaste(d, 'translate');
    expect(toastTexts(d)).toContain('クリップボードを読み取れません');
  });
  it('メモに送る adds the translation at the end of the memo; 元に戻す takes back only that addition', async () => {
    const { f, d } = await readyDash();
    trRun(d, 'translate');
    f.gens[0]?.end({ k: 'done', x: 'Hello' });
    await flush();
    const before = d.dataOf<MemoData>('memo').text;
    trToMemo(d, 'translate');
    expect(d.dataOf<MemoData>('memo').text).toBe(before + '\n\nHello');
    const t = d.ui.toasts.find(x => x.text === 'メモの末尾に追加しました');
    expect(t?.kind).toBe('ok');
    t?.act?.fn();
    expect(d.dataOf<MemoData>('memo').text).toBe(before);
  });
});
