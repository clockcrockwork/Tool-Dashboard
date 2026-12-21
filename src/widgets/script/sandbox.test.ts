import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSandboxMessage, sandboxEngine, type SandboxHost } from './sandbox';
import type { ScriptEvent, ScriptOutcome } from './engine';

/** A stand-in for the page: records the iframe made and what was posted to it (no code runs in the unit tests). */
type FakeFrame = {
  attrs: Record<string, string>; hidden: boolean; title: string; srcdoc: string; removed: boolean;
  onload: (() => void) | null; sent: { m: Record<string, unknown>; o: string; ports: MessagePort[] } | null;
  setAttribute: (k: string, v: string) => void; addEventListener: (t: string, fn: () => void) => void; remove: () => void;
  contentWindow: { postMessage: (m: Record<string, unknown>, o: string, ports: MessagePort[]) => void };
};
function fakeHost(): { host: SandboxHost; frames: FakeFrame[] } {
  const frames: FakeFrame[] = [];
  const mk = (): FakeFrame => {
    const f: FakeFrame = {
      attrs: {}, hidden: false, title: '', srcdoc: '', removed: false, onload: null, sent: null,
      setAttribute: (k, v) => { f.attrs[k] = v; },
      addEventListener: (t, fn) => { if (t === 'load') f.onload = fn; },
      remove: () => { f.removed = true; },
      contentWindow: { postMessage: (m, o, ports) => { f.sent = { m, o, ports }; } },
    };
    return f;
  };
  const at = { append: (f: FakeFrame) => { frames.push(f); } };
  const doc = { createElement: () => mk() };
  return { host: { mount: () => at as unknown as HTMLElement, doc: () => doc as unknown as Document, now: () => 0 }, frames };
}
const tick = (): Promise<void> => new Promise(r => setTimeout(r, 5));

afterEach(() => { vi.useRealTimers(); });

describe('スクリプトの実エンジン（sandbox、P4e）', () => {
  it('makes a hidden iframe with scripts only (no same origin) whose CSP blocks every connection', () => {
    const { host, frames } = fakeHost();
    sandboxEngine(host).run({ runId: 1, code: 'return 1', input: '', limitMs: null }, () => {});
    const f = frames[0];
    if (!f) throw new Error('no frame');
    expect(f.attrs.sandbox).toBe('allow-scripts');
    expect(f.hidden).toBe(true);
    expect(f.srcdoc).toContain(`content="default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:"`);
    expect(f.srcdoc).not.toContain('allow-same-origin');
    // The code goes over only once the frame loaded, with the port; never into the frame's document.
    expect(f.srcdoc).not.toContain('return 1');
    expect(f.sent).toBeNull();
  });

  it('passes the code, the input and a port on load; logs and the end come back through the port, then the frame is removed', async () => {
    const { host, frames } = fakeHost();
    const evs: ScriptEvent[] = [];
    const run = sandboxEngine(host).run({ runId: 1, code: 'console.log(1)\nreturn input', input: 'abc', limitMs: null }, (e) => { evs.push(e); });
    const f = frames[0];
    f?.onload?.();
    const sent = f?.sent;
    if (!f || !sent) throw new Error('not sent');
    expect(sent.o).toBe('*');
    expect(sent.m).toMatchObject({ code: 'console.log(1)\nreturn input', input: 'abc' });
    const port = sent.ports[0];
    if (!port) throw new Error('no port');
    let out: ScriptOutcome | null = null;
    void run.done.then((o) => { out = o; });
    port.postMessage({ k: 'ready' });
    port.postMessage({ k: 'logs', a: [{ k: 'log', x: '1', t: 2 }, { k: 'nope', x: 'x', t: 1 }] });
    port.postMessage({ k: 'done', x: 'abc', raw: 'abc', ty: 'string', t: 3 });
    await tick();
    expect(evs).toEqual([{ k: 'log', x: '1', t: 2 }]);
    expect(out).toEqual({ k: 'done', x: 'abc', raw: 'abc', ty: 'string', t: 3 });
    expect(f.removed).toBe(true);
    port.close();
  });

  it('強制停止 removes the frame (its Worker goes with it) and nothing arrives afterwards', async () => {
    const { host, frames } = fakeHost();
    const evs: ScriptEvent[] = [];
    const run = sandboxEngine(host).run({ runId: 1, code: 'while (true) {}', input: '', limitMs: null }, (e) => { evs.push(e); });
    const f = frames[0];
    f?.onload?.();
    const port = f?.sent?.ports[0];
    run.stop();
    expect(f?.removed).toBe(true);
    port?.postMessage({ k: 'logs', a: [{ k: 'log', x: 'late', t: 1 }] });
    await tick();
    expect(evs).toEqual([]);
    port?.close();
  });

  it('no 「ready」 from the sandbox within 10 seconds: a failure instead of 「実行中」 for ever', async () => {
    vi.useFakeTimers();
    const { host, frames } = fakeHost();
    const run = sandboxEngine(host).run({ runId: 1, code: 'return 1', input: '', limitMs: null }, () => {});
    let out: ScriptOutcome | null = null;
    void run.done.then((o) => { out = o; });
    await vi.advanceTimersByTimeAsync(10_001);
    expect(out).toMatchObject({ k: 'fail', x: '実行環境を起動できませんでした', ln: 0 });
    expect(frames[0]?.removed).toBe(true);
  });

  it('without a page (no document): a failure, nothing run', async () => {
    const run = sandboxEngine({ mount: () => null, doc: () => null, now: () => 0 }).run({ runId: 1, code: 'return 1', input: '', limitMs: null }, () => {});
    await expect(run.done).resolves.toMatchObject({ k: 'fail', x: 'この環境ではスクリプトを実行できません' });
  });

  it('checks what the sandbox sends (it is the user\'s code): shapes, lengths and lines within the code', () => {
    expect(readSandboxMessage(null, 3)).toEqual({ events: [], end: null });
    expect(readSandboxMessage({ k: 'ready' }, 3)).toEqual({ events: [], end: null });
    expect(readSandboxMessage({ k: 'clear' }, 3).events).toEqual([{ k: 'clear' }]);
    const logs = readSandboxMessage({ k: 'logs', a: [{ k: 'warn', x: 'w'.repeat(5000), t: -1 }, { k: 'info', x: 'i', t: 1 }, 'x'] }, 3);
    expect(logs.events).toEqual([{ k: 'warn', x: 'w'.repeat(4000), t: 0 }]);
    expect(readSandboxMessage({ k: 'done', x: 1, raw: 2, ty: '', t: 'x' }, 3).end).toEqual({ k: 'done', x: '', raw: null, ty: 'undefined', t: 0 });
    // The worker sends the value once (raw); it is also what is shown, cut to 1,000,000 characters.
    expect(readSandboxMessage({ k: 'done', raw: 'abc', ty: 'string', t: 1 }, 3).end).toEqual({ k: 'done', x: 'abc', raw: 'abc', ty: 'string', t: 1 });
    expect(readSandboxMessage({ k: 'done', raw: 'a'.repeat(1_000_005), ty: 'string', t: 1 }, 3).end).toMatchObject({ x: 'a'.repeat(1_000_000), raw: 'a'.repeat(1_000_000) });
    expect(readSandboxMessage({ k: 'fail', x: 'TypeError: x', ln: 2, t: 4 }, 3).end).toEqual({ k: 'fail', x: 'TypeError: x', ln: 2, t: 4 });
    // A line outside the code (the wrapper) is not shown as a line of the code.
    expect(readSandboxMessage({ k: 'fail', x: 'E', ln: 9, t: 4 }, 3).end).toMatchObject({ ln: 0 });
    expect(readSandboxMessage({ k: 'syn', x: 'SyntaxError: Unexpected token', ln: 3 }, 3).end).toEqual({ k: 'fail', x: 'SyntaxError: Unexpected token', ln: 3, syn: true, t: 0 });
    expect(readSandboxMessage({ k: 'fail', syn: true, x: '', ln: 1.5 }, 3).end).toEqual({ k: 'fail', x: 'Error', ln: 0, syn: true, t: 0 });
  });
});
