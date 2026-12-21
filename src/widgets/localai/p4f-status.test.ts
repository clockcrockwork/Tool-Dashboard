import { afterEach, describe, expect, it } from 'vitest';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { runtimeOf } from '../../app/runtime/runtime';
import { toastTexts } from '../../app/runtime/test-fixtures';
import { reloadStops } from '../../app/store/overlays';
import { WIDGET_DATA } from '../index';
import { resetAiEngine, setAiEngine } from './engine';
import { AI_CAUTION, AI_IDLE_MS, DL_BROKEN, DL_FAIL, OFFLINE_BAND } from './localai';
import { aiCancel, aiGenerate, aiOf, aiPhase, aiPrepare, aiRefresh, bandOf, targetOf, type AiWaiter } from './status';
import { fakeAi, flush } from './test-engine';

/** P4f: what the shared state adds for the real engine (offline, the failure words, letting go after a while, the first answer, reload). */
let clock = new Date(2026, 11, 21, 10, 0, 0).getTime();
const dash = (): Dashboard => new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA, now: () => clock, setTimeout: () => 0 });
const waiter = (id: string, log: string[]): AiWaiter => ({ id, go: () => { log.push(id + ':go'); }, drop: (why) => { log.push(id + ':' + why); } });
const req = { runId: 1, task: 'translate', text: 'a', from: '自動', to: '英語', tone: '自然' } as const;

afterEach(() => { resetAiEngine(); });

async function ready(d: Dashboard, f: ReturnType<typeof fakeAi>): Promise<void> {
  aiPrepare(d);
  f.preps.at(-1)?.end({ k: 'ready' });
  await flush();
  expect(aiPhase(d)).toBe('ready');
}

describe('P4f ローカルAI: 共有の状態', () => {
  it('offline with nothing stored: the band says why (no button) and nothing starts; a stored model still loads', async () => {
    const f = fakeAi();
    const d = dash();
    d.ui.online = false;
    expect(bandOf(d)).toMatchObject({ text: OFFLINE_BAND, act: null });
    const log: string[] = [];
    aiPrepare(d, waiter('translate', log));
    expect(f.preps).toHaveLength(0);
    expect(log).toEqual(['translate:fail']);
    expect(toastTexts(d)).toContain(OFFLINE_BAND);

    f.stores.add('標準/' + targetOf(d).backend);
    await aiRefresh(d);
    expect(bandOf(d)).toMatchObject({ text: 'AIは停止中です', act: 'prepare' });
    aiPrepare(d);
    expect(f.preps).toHaveLength(1);
  });
  it("the engine's GPU answer decides 自動 before anything is downloaded (a GPU without shader-f16 → the CPU)", async () => {
    const f = fakeAi();
    const asked: number[] = [];
    setAiEngine({ ...f, gpu: () => { asked.push(1); return Promise.resolve(false); } });
    const d = dash();
    await aiRefresh(d);
    expect(aiOf(d).gpuOk).toBe(false);
    expect(targetOf(d)).toMatchObject({ backend: 'CPU', usable: true });
    await aiRefresh(d);
    expect(asked).toHaveLength(1);
    // 「GPU」 chosen: the band offers the CPU instead (nothing to prepare on this GPU).
    d.g.gs.aiEngine = 'GPU';
    expect(targetOf(d)).toMatchObject({ backend: 'GPU', usable: false });
    expect(bandOf(d)).toMatchObject({ text: 'この端末ではGPUで動かせません', act: 'cpu' });
  });
  it('a download that fails says so (not 「メモリ不足」); a failed load keeps the band\'s words; 空き容量不足 keeps the engine\'s', async () => {
    const f = fakeAi();
    const d = dash();
    aiPrepare(d);
    f.preps[0]?.on({ k: 'dl', got: 0.1, total: 1 });
    f.preps[0]?.end({ k: 'fail', x: 'TypeError: Failed to fetch' });
    await flush();
    expect(aiPhase(d)).toBe('err');
    expect(bandOf(d).text).toBe(DL_FAIL);

    // Failing before any progress (the first file refused) is a failed download too; a broken file says so.
    aiPrepare(d);
    f.preps[1]?.end({ k: 'fail', x: 'HTTP 404' });
    await flush();
    expect(aiOf(d).note).toBe(DL_FAIL);
    aiPrepare(d);
    f.preps[2]?.on({ k: 'dl', got: 1, total: 1 });
    f.preps[2]?.end({ k: 'fail', x: DL_BROKEN });
    await flush();
    expect(aiOf(d).note).toBe(DL_BROKEN);

    aiPrepare(d);
    f.preps[3]?.on({ k: 'load' });
    f.preps[3]?.end({ k: 'fail', x: 'out of memory' });
    await flush();
    expect(aiOf(d).note).toBe('');

    aiPrepare(d);
    f.preps[4]?.end({ k: 'space', x: 'この端末の空き容量が足りません（あと約0.3GB必要です）' });
    await flush();
    expect(aiPhase(d)).toBe('space');
    expect(aiOf(d).note).toBe('この端末の空き容量が足りません（あと約0.3GB必要です）');
  });
  it('a reload asks while the model is being prepared (also from the settings), by the name ローカルAI', async () => {
    const f = fakeAi();
    const d = dash();
    expect(reloadStops(d)).toEqual([]);
    aiPrepare(d);
    expect(reloadStops(d)).toEqual(['ローカルAI']);
    aiCancel(d);
    expect(reloadStops(d)).toEqual([]);
    aiPrepare(d);
    f.preps[1]?.end({ k: 'ready' });
    await flush();
    expect(reloadStops(d)).toEqual([]);
  });
  it('after about 10 minutes without use the model leaves the memory (the stored files stay); each use starts the time again', async () => {
    const f = fakeAi();
    const d = dash();
    await ready(d, f);
    clock += AI_IDLE_MS - 1000;
    runtimeOf(d).sched.run();
    expect(aiPhase(d)).toBe('ready');
    // A generation in progress is never let go; its end starts the time again.
    const job = aiGenerate(d, 'translate', req, () => {});
    expect(job).not.toBeNull();
    clock += 2000;
    runtimeOf(d).sched.run();
    expect(aiPhase(d)).toBe('ready');
    f.gens[0]?.end({ k: 'done', x: 'b' });
    await flush();
    clock += AI_IDLE_MS - 1000;
    runtimeOf(d).sched.run();
    expect(aiPhase(d)).toBe('ready');
    clock += 1000;
    runtimeOf(d).sched.run();
    expect(aiPhase(d)).toBe('idle');
    expect(f.unloads).toBe(1);
    expect(bandOf(d)).toMatchObject({ text: 'AIは停止中です', btn: '読み込む' });
  });
  it('「事実と異なることがあります」 once, before the first answer of the page', async () => {
    const f = fakeAi();
    const d = dash();
    await ready(d, f);
    aiGenerate(d, 'translate', req, () => {});
    expect(toastTexts(d).filter(t => t === AI_CAUTION)).toHaveLength(1);
    f.gens[0]?.end({ k: 'done', x: 'b' });
    await flush();
    aiGenerate(d, 'translate', { ...req, runId: 2 }, () => {});
    expect(toastTexts(d).filter(t => t === AI_CAUTION)).toHaveLength(1);
  });
});
