/**
 * テストとストーリー用の手で動かすエンジン（何もダウンロード・生成しない。テストが進み具合と文を渡す）. 本番のビルドには入らない
 * （テストとストーリーからだけ読む）。
 */
import { setAiEngine, type AiEngine, type AiTarget, type GenOutcome, type GenRequest, type PrepareEvent, type PrepareOutcome } from './engine';

export type FakePrep = { t: AiTarget; on: (e: PrepareEvent) => void; end: (o: PrepareOutcome) => void; stopped: boolean };
export type FakeGen = { req: GenRequest; on: (text: string) => void; end: (o: GenOutcome) => void; stopped: boolean };
export type FakeAi = AiEngine & { preps: FakePrep[]; gens: FakeGen[]; stores: Set<string>; unloads: number; removes: AiTarget[] };

export function fakeAi(): FakeAi {
  const f: FakeAi = {
    name: 'fake', available: true, preps: [], gens: [], stores: new Set(), unloads: 0, removes: [],
    stored: t => Promise.resolve(f.stores.has(t.model + '/' + t.backend)),
    prepare: (t, on) => {
      let end: (o: PrepareOutcome) => void = () => {};
      const done = new Promise<PrepareOutcome>((ok) => { end = ok; });
      const p: FakePrep = { t, on, end, stopped: false };
      f.preps.push(p);
      return { done, stop: () => { p.stopped = true; } };
    },
    generate: (req, on) => {
      let end: (o: GenOutcome) => void = () => {};
      const done = new Promise<GenOutcome>((ok) => { end = ok; });
      const g: FakeGen = { req, on, end, stopped: false };
      f.gens.push(g);
      return { done, stop: () => { g.stopped = true; } };
    },
    unload: () => { f.unloads++; },
    remove: (t) => { f.removes.push(t); f.stores.delete(t.model + '/' + t.backend); return Promise.resolve(true); },
  };
  setAiEngine(f);
  return f;
}

export const flush = async (): Promise<void> => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
