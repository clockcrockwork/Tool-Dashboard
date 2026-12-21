import { afterEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { toastTexts } from '../../app/runtime/test-fixtures';
import { WIDGET_DATA } from '../index';
import { NO_ENGINE_TEXT, PENDING_ENGINE, resetAiEngine } from './engine';
import { AI_DEFAULTS, aiBand, aiEngineNote, aiMainLabel, aiModelNote, aiStatusLine, backendOf } from './localai';
import {
  aiAvailable, aiCancel, aiCanDelete, aiDeleteAsk, aiGenLimitMs, aiGenerate, aiMain, aiOf, aiPhase, aiPrepare, aiRefresh, aiSetEngine, aiSetModel, aiSim, aiStopGen, bandAct, bandOf,
  showAi, targetOf, type AiWaiter,
} from './status';
import { fakeAi, flush } from './test-engine';

const NOW = new Date(2026, 10, 19, 10, 24, 36).getTime();
const dash = (): Dashboard => new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA, now: () => NOW, setTimeout: () => 0 });
const waiter = (id: string, log: string[]): AiWaiter => ({ id, go: () => { log.push(id + ':go'); }, drop: (why) => { log.push(id + ':' + why); } });

afterEach(() => { resetAiEngine(); });

describe('ローカルAI: 帯と全体設定の文（プロトタイプの計算）', () => {
  const base = { engine: true, pct: 0, got: 0, total: 0, model: '標準' as const, have: false, usable: true };
  it('未準備・停止中・ダウンロード中・読み込み中・使える・失敗', () => {
    expect(aiBand({ ...base, st: 'idle' })).toMatchObject({ cls: 'show', text: '端末内で動くAIです。初回のみ約1.0GB', btn: '準備する', btnCls: 'pri', act: 'prepare' });
    expect(aiBand({ ...base, st: 'idle', have: true })).toMatchObject({ text: 'AIは停止中です', btn: '読み込む' });
    expect(aiBand({ ...base, st: 'dl', pct: 0.42, got: 0.42, total: 1 })).toMatchObject({ bar: true, pct: '0.420', text: 'モデルを保存中 42%（0.4 / 1.0GB）', btn: '中止', btnCls: '', act: 'cancel' });
    expect(aiBand({ ...base, st: 'load' })).toMatchObject({ spin: true, text: 'AIを読み込み中…', act: null });
    expect(aiBand({ ...base, st: 'ready' })).toMatchObject({ cls: '', act: null });
    expect(aiBand({ ...base, st: 'err' })).toMatchObject({ text: '読み込めませんでした。メモリ不足の可能性があります', btn: 'もう一度', act: 'retry' });
    expect(aiBand({ ...base, st: 'space', note: '空き容量が足りません（あと0.6GB必要）' })).toMatchObject({ text: '空き容量が足りません（あと0.6GB必要）', act: 'retry' });
  });
  it('実行部分の軸: この版に実行部分が無ければ、モデルの状態や GPU に関わらず最初から「この版ではローカルAIを使えません」（ボタンなし）', () => {
    const none = { cls: 'show', spin: false, bar: false, pct: '0', text: 'この版ではローカルAIを使えません', btn: '', btnCls: '', act: null };
    expect(aiBand({ ...base, engine: false, st: 'idle' })).toEqual(none);
    expect(aiBand({ ...base, engine: false, st: 'idle', usable: false })).toEqual(none);
    expect(aiBand({ ...base, engine: false, st: 'idle', have: true })).toEqual(none);
  });
  it('GPU を選んで使えない端末では黙って切り替えず「CPUに切替」', () => {
    expect(backendOf('自動', true)).toEqual({ backend: 'GPU', usable: true });
    expect(backendOf('自動', false)).toEqual({ backend: 'CPU', usable: true });
    expect(backendOf('GPU', false)).toEqual({ backend: 'GPU', usable: false });
    expect(aiBand({ ...base, st: 'idle', usable: false })).toMatchObject({ text: 'この端末ではGPUで動かせません', btn: 'CPUに切替', act: 'cpu' });
  });
  it('全体設定の状態・区分・動かし方・ボタンの文', () => {
    expect(aiStatusLine(true, 'idle', false, '標準', 'GPU')).toBe('未準備・標準・GPU（WebLLM）');
    expect(aiStatusLine(true, 'idle', true, '軽量', 'CPU')).toBe('停止中・軽量・CPU（wllama）');
    expect(aiStatusLine(false, 'idle', false, '標準', 'CPU')).toBe('この版では使えません・標準・CPU（wllama）');
    expect(aiModelNote('高品質', true)).toBe('Qwen3 4B・約2.3GB。答えは丁寧になりますが、性能の高い端末が必要です。保存済み。');
    // The CPU files (GGUF) are a little larger than the GPU ones (MLC).
    expect(aiModelNote('標準', false, 'CPU')).toBe('Qwen3 1.7B・約1.1GB。翻訳と短い相談に向いた大きさです。');
    expect(aiEngineNote('自動', false, false)).toBe('CPUで動かします（wllama）。この端末ではGPUが使えないためです。単一スレッドで動くため遅くなります。');
    expect(aiEngineNote('GPU', false, true)).toBe('この端末ではGPUを使えません');
    expect(aiMainLabel('idle', false, '軽量')).toBe('準備する（約0.4GB）');
    expect(aiMainLabel('idle', false, '高品質', 'CPU')).toBe('準備する（約2.5GB）');
    expect(aiMainLabel('ready', true, '標準')).toBe('停止してメモリを空ける');
    expect(aiMainLabel('dl', false, '標準')).toBe('ダウンロードを中止');
  });
});

describe('ローカルAI: 共有の状態（明示の操作だけで準備する・同時に1つだけ生成する）', () => {
  it('P2: no engine in this build — known from the start (no button, no waiting state); a remembered operation ends at once', async () => {
    const d = dash();
    expect(PENDING_ENGINE).toMatchObject({ name: 'pending', available: false });
    expect(aiAvailable()).toBe(false);
    expect(bandOf(d)).toMatchObject({ cls: 'show', text: 'この版ではローカルAIを使えません', act: null });
    const log: string[] = [];
    aiPrepare(d, waiter('translate', log));
    expect(log).toEqual(['translate:noengine']);
    expect(aiPhase(d)).toBe('idle');
    expect(aiOf(d).pct).toBe(0);
    expect(toastTexts(d)).toContain(NO_ENGINE_TEXT);
    expect(NO_ENGINE_TEXT).toBe('この版にはローカルAIの実行部分が入っていないため使えません（モデルはダウンロードしていません）');
    aiMain(d);
    expect(aiPhase(d)).toBe('idle');
    await aiRefresh(d);
    expect(aiCanDelete(d)).toBe(false);
  });
  it('the generation limit is one named default read through one accessor', () => {
    expect(AI_DEFAULTS.genLimitMs).toBe(2 * 60 * 1000);
    expect(aiGenLimitMs(dash(), 'translate')).toBe(AI_DEFAULTS.genLimitMs);
  });
  it('stories and the gallery can draw the model axis as a sample without an engine; the actions still follow the engine', () => {
    const d = dash();
    showAi(d, { st: 'dl', pct: 0.45, sample: true });
    // No WebGPU here: 自動 runs on the CPU, whose 標準 file is about 1.1GB.
    expect(bandOf(d).text).toBe('モデルを保存中 45%（0.5 / 1.1GB）');
    expect(aiCanDelete(d)).toBe(false);
  });
  it('nothing starts by itself: creating the Dashboard and reading the stored state never prepares', async () => {
    const f = fakeAi();
    const d = dash();
    await aiRefresh(d);
    bandOf(d);
    expect(f.preps).toHaveLength(0);
    expect(f.gens).toHaveLength(0);
  });
  it('download → loading → ready, then the remembered operations run one at a time', async () => {
    const f = fakeAi();
    const d = dash();
    const log: string[] = [];
    aiPrepare(d, waiter('translate', log));
    aiPrepare(d, waiter('chat', log));
    expect(f.preps).toHaveLength(1);
    const p = f.preps[0];
    if (!p) throw new Error('no prepare');
    expect(p.t).toEqual({ model: '標準', backend: targetOf(d).backend });
    p.on({ k: 'dl', got: 0.45, total: 1 });
    expect(bandOf(d)).toMatchObject({ bar: true, text: 'モデルを保存中 45%（0.5 / 1.0GB）' });
    p.on({ k: 'load' });
    expect(bandOf(d).text).toBe('AIを読み込み中…');
    p.end({ k: 'ready' });
    await flush();
    expect(aiPhase(d)).toBe('ready');
    expect(bandOf(d).cls).toBe('');
    // Each go() here starts nothing, so both run in order.
    expect(log).toEqual(['translate:go', 'chat:go']);
    expect(aiCanDelete(d)).toBe(true);
  });
  it('one generation at a time; a waiting operation runs when the generation ends', async () => {
    const f = fakeAi();
    const d = dash();
    aiPrepare(d);
    f.preps[0]?.end({ k: 'ready' });
    await flush();
    const job = aiGenerate(d, 'translate', { runId: 1, task: 'translate', text: 'a', from: '自動', to: '英語', tone: '自然' }, () => {});
    expect(job).not.toBeNull();
    expect(aiGenerate(d, 'chat', { runId: 2, task: 'chat', turns: [], len: '普通' }, () => {})).toBeNull();
    const log: string[] = [];
    aiPrepare(d, waiter('chat', log));
    expect(log).toEqual([]);
    aiStopGen(d, 'translate');
    expect(f.gens[0]?.stopped).toBe(true);
    expect(aiOf(d).gen).toBeNull();
    expect(log).toEqual(['chat:go']);
  });
  it('中止 drops the remembered operations; a late progress or result of the stopped download does nothing', async () => {
    const f = fakeAi();
    const d = dash();
    const log: string[] = [];
    aiPrepare(d, waiter('chat', log));
    f.preps[0]?.on({ k: 'dl', got: 0.1, total: 1 });
    bandAct(d);
    expect(f.preps[0]?.stopped).toBe(true);
    expect(aiPhase(d)).toBe('idle');
    expect(log).toEqual(['chat:cancel']);
    f.preps[0]?.on({ k: 'dl', got: 0.9, total: 1 });
    f.preps[0]?.end({ k: 'ready' });
    await flush();
    expect(aiPhase(d)).toBe('idle');
    expect(aiOf(d).pct).toBe(0);
  });
  it('失敗 → 「もう一度」 starts again; 空き容量 shows the engine\'s words', async () => {
    const f = fakeAi();
    const d = dash();
    const log: string[] = [];
    aiPrepare(d, waiter('translate', log));
    f.preps[0]?.end({ k: 'fail', x: 'out of memory' });
    await flush();
    expect(aiPhase(d)).toBe('err');
    expect(log).toEqual(['translate:fail']);
    bandAct(d);
    expect(f.preps).toHaveLength(2);
    f.preps[1]?.end({ k: 'space', x: '空き容量が足りません' });
    await flush();
    expect(bandOf(d)).toMatchObject({ text: '空き容量が足りません', btn: 'もう一度' });
  });
  it('another model or way of running is 未準備 again (stops the download, unloads a ready model)', async () => {
    const f = fakeAi();
    const d = dash();
    aiPrepare(d);
    f.preps[0]?.end({ k: 'ready' });
    await flush();
    aiSetModel(d, '軽量');
    expect(d.g.gs.aiModel).toBe('軽量');
    expect(aiPhase(d)).toBe('idle');
    aiPrepare(d);
    aiSetEngine(d, 'GPU');
    expect(f.preps[1]?.stopped).toBe(true);
    expect(d.g.gs.aiEngine).toBe('GPU');
  });
  it('「停止してメモリを空ける」 and 「モデルを削除」 (with the confirmation)', async () => {
    const f = fakeAi();
    const d = dash();
    aiMain(d);
    f.preps[0]?.end({ k: 'ready' });
    await flush();
    aiMain(d);
    expect(f.unloads).toBe(1);
    expect(aiPhase(d)).toBe('idle');
    expect(toastTexts(d)).toContain('AIを停止しました');
    aiDeleteAsk(d);
    expect(d.ui.dlg).toMatchObject({ title: '保存したモデルを削除しますか？', msg: '約1.1GBの空きができます。次にAIを使うときは、もう一度ダウンロードが必要です。', okLabel: '削除する', bad: true });
    d.dialogOk();
    await flush();
    expect(f.removes).toHaveLength(1);
    expect(aiCanDelete(d)).toBe(false);
    expect(toastTexts(d)).toContain('モデルを削除しました');
  });
  it('表示テスト（開発用のビルド）: 「AI: 失敗」 shows the failed band without pretending a download; 「AI: GPUなし」', () => {
    const f = fakeAi();
    const d = dash();
    aiSim(d, 'simErr');
    aiPrepare(d);
    expect(f.preps).toHaveLength(0);
    expect(aiPhase(d)).toBe('err');
    aiSim(d, 'noGpu');
    aiCancel(d);
    aiSetEngine(d, 'GPU');
    expect(bandOf(d)).toMatchObject({ text: 'この端末ではGPUで動かせません', act: 'cpu' });
    bandAct(d);
    expect(d.g.gs.aiEngine).toBe('CPU');
  });
  it('the state is not saved: only the model and the way of running are in the global section', async () => {
    const store = memoryStore();
    const d = new Dashboard({ store, dataDefs: WIDGET_DATA, now: () => NOW, setTimeout: () => 0 });
    const stop = d.start();
    aiSetModel(d, '高品質');
    aiOf(d).st = 'ready';
    await nextTick();
    stop();
    const text = [...store.keys()].map(k => store.get(k) ?? '').join('\n');
    expect(text).toContain('"aiModel":"高品質"');
    expect(text).not.toContain('ready');
    const back = new Dashboard({ store, dataDefs: WIDGET_DATA, now: () => NOW, setTimeout: () => 0 });
    expect(back.g.gs.aiModel).toBe('高品質');
    expect(aiPhase(back)).toBe('idle');
  });
});
