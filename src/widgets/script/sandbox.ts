/**
 * スクリプトの実エンジン（P4e、利用者の決定 2026-12-21「iframe＋Worker」「通信は止める」）. `engine.ts` の取り決めの形で、
 * **ダッシュボードとは別の realm** で利用者のコードを動かす。
 *
 * 仕組み（実行のたびに新しく作り、終わったら捨てる）:
 * 1. 隠した `<iframe sandbox="allow-scripts">`（`allow-same-origin` を付けない → オリジンは "null"。ダッシュボードの DOM・
 *    localStorage・IndexedDB・Cookie に届かない）。中身は `srcdoc` の小さな起動の文（`BOOT`）で、先頭の CSP
 *    `default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:` が**通信をすべて止める**（fetch・XHR・WebSocket・
 *    EventSource・外の importScripts・画像の読み込み）。
 * 2. 起動の文が Blob の Worker（`PRELUDE`）を作り、利用者のコードを別の Blob（`async function (console, sleep, input) {…}`）に
 *    して `importScripts` で読む。コードの文字は Blob の中身になるだけで、ダッシュボードでも iframe でも評価しない（eval・
 *    `new Function` を使わない。rules G1）。
 * 3. ダッシュボードとは `MessageChannel` の口だけでやり取りする（iframe に渡すのは口とコードと入力だけ）。届いた値は形を確かめ、
 *    文字の長さを切ってから使う（向こうは利用者のコードなので、何が届いてもよいように）。
 * 4. 強制停止・時間切れ・終わり: iframe を外す。中の Worker ごと止まる（無限ループでも）。
 *
 * 行番号: 利用者のコードの前に 1 行あるので、Blob の行から 1 を引く。書き方の誤りは `importScripts` の例外の行（WebKit の
 * `line`、Firefox の `lineNumber`）、無ければ同じ Blob をそのまま Worker で開いたときの `error` の `lineno`（Chromium）。
 * 実行中の例外は stack の中の利用者の Blob の行。
 *
 * 口を使えるのは PRELUDE の閉じた関数だけ: 利用者のコードからは `postMessage` を取り上げてあり、起動の文も終わり（done・fail・syn）の
 * あとは何も渡さず、書き方の誤りの行を探し直すのも 1 回だけ（偽の知らせで Worker を増やせない）。
 *
 * 上限: 時間は Dashboard の期限（`status.ts`）で止める。メモリの上限は無い（ブラウザがそのタブを止めることがある。
 * docs/lgd/deferred.md「P4e」）。
 */
import type { ScriptEngine, ScriptEvent, ScriptOutcome, ScriptRequest, ScriptRun } from './engine';

/** Worker の中（利用者のコードと同じ realm）. 値の見せ方はプロトタイプ `scrMk` の `show` のまま. */
const PRELUDE = `(() => {
"use strict";
// Only this closure can answer the frame: the user's code (same global, loaded by importScripts) gets no postMessage and
// none of these names (a classic script's top-level const would be shared with it).
const send = postMessage.bind(self);
try { delete Object.getPrototypeOf(self).postMessage; } catch (e) { /* kept: the own property below still hides it */ }
try { delete self.constructor.prototype.postMessage; } catch (e) { /* same */ }
try { Object.defineProperty(self, "postMessage", { value: undefined, writable: false, configurable: false }); } catch (e) { /* same */ }
const T0 = performance.now();
const clock = () => Math.round(performance.now() - T0);
const show = (v, d) => {
  if (typeof v === "string") return d ? JSON.stringify(v) : v;
  if (v === undefined) return "undefined";
  if (v === null) return "null";
  if (typeof v === "function") return "ƒ " + (v.name || "(無名)");
  if (typeof v === "bigint") return v + "n";
  if (typeof v !== "object") return String(v);
  try {
    if (v instanceof Error) return v.name + ": " + v.message;
    if (v instanceof Date) return isNaN(v) ? "Invalid Date" : v.toISOString();
    if (d > 2) return Array.isArray(v) ? "[…]" : "{…}";
    if (v instanceof Map) return "Map(" + v.size + ") {" + Array.from(v).slice(0, 20).map((e) => show(e[0], d + 1) + " => " + show(e[1], d + 1)).join(", ") + "}";
    if (v instanceof Set) return "Set(" + v.size + ") {" + Array.from(v).slice(0, 20).map((e) => show(e, d + 1)).join(", ") + "}";
    if (Array.isArray(v)) return "[" + v.slice(0, 50).map((e) => show(e, d + 1)).join(", ") + (v.length > 50 ? ", …" : "") + "]";
    const ks = Object.keys(v);
    return "{" + ks.slice(0, 30).map((k) => k + ": " + show(v[k], d + 1)).join(", ") + (ks.length > 30 ? ", …" : "") + "}";
  } catch (e) { return "{…}"; }
};
let q = [], last = 0, timer = 0, over = false;
const flush = () => { if (timer) { clearTimeout(timer); timer = 0; } last = performance.now(); if (q.length) { send({ k: "logs", a: q }); q = []; } };
const emit = (k, args) => {
  if (over) return;
  q.push({ k: k, t: clock(), x: Array.prototype.map.call(args, (a) => show(a, 0)).join(" ").slice(0, 4000) });
  if (q.length > 200) q = q.slice(-200);
  if (performance.now() - last > 50) flush(); else if (!timer) timer = setTimeout(flush, 50);
};
const con = Object.freeze({
  log: function () { emit("log", arguments); }, info: function () { emit("log", arguments); }, debug: function () { emit("log", arguments); },
  warn: function () { emit("warn", arguments); }, error: function () { emit("err", arguments); },
  table: function (v) { emit("log", [v]); }, clear: function () { q = []; send({ k: "clear" }); }
});
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, Number(ms) || 0)));
const lineIn = (st, u) => {
  const s = String(st || ""), i = s.indexOf(u + ":");
  if (i < 0) return 0;
  const n = parseInt(s.slice(i + u.length + 1), 10);
  return n > 1 ? n - 1 : 0;
};
const errText = (e) => (e && typeof e === "object" && e.name ? e.name + ": " + e.message : "throw " + show(e, 1));
const end = (m) => { if (over) return; flush(); over = true; send(m); };
self.addEventListener("error", (ev) => { ev.preventDefault(); emit("err", [String(ev.message)]); });
self.addEventListener("unhandledrejection", (ev) => { ev.preventDefault(); emit("err", ["Uncaught (in promise) " + errText(ev.reason)]); });
self.onmessage = (ev) => {
  self.onmessage = null;
  send({ k: "ready" });
  const u = String(ev.data.u), input = String(ev.data.input);
  try { importScripts(u); } catch (e) {
    const n = e && (typeof e.line === "number" ? e.line : typeof e.lineNumber === "number" ? e.lineNumber : 0);
    const msg = String(e && e.message).replace(/^Failed to execute 'importScripts'[^:]*: /, "");
    end({ k: "syn", x: (e && e.name ? e.name : "SyntaxError") + ": " + msg, ln: n > 1 ? n - 1 : 0 });
    return;
  }
  const fn = self.__lgdScript;
  if (typeof fn !== "function") { end({ k: "fail", x: "SyntaxError: コードの終わりの } が足りないか多すぎます", ln: 0, t: 0 }); return; }
  let p;
  try { p = fn.call(undefined, con, sleep, input); } catch (e) { end({ k: "fail", x: errText(e), ln: lineIn(e && e.stack, u), t: clock() }); return; }
  Promise.resolve(p).then((v) => {
    // Cut here (the dashboard keeps 1,000,000 characters), so a huge value never reaches its main thread.
    const s = v === undefined ? null : (typeof v === "string" ? v : show(v, 1)).slice(0, 1000000);
    end({ k: "done", t: clock(), ty: v === null ? "null" : Array.isArray(v) ? "array" : typeof v, raw: s });
  }, (e) => { end({ k: "fail", x: errText(e), ln: lineIn(e && e.stack, u), t: clock() }); });
};
})();
`;

/** The line before the user's code in its Blob (so the code's line n is the Blob's line n + 1). */
const HEAD = 'self.__lgdScript = async function (console, sleep, input) {\n';
const TAIL = '\n};\n';

/** iframe の起動の文（srcdoc）. Worker を作り、届いたものを口へそのまま渡す。書き方の誤りの行が分からないときだけ Blob を Worker で開き直す. */
const BOOT = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:"><script>
onmessage = (ev) => {
  onmessage = null;
  const port = ev.ports && ev.ports[0];
  if (!port) return;
  const d = ev.data || {};
  const mk = (s) => URL.createObjectURL(new Blob([s], { type: "text/javascript" }));
  let w;
  try {
    const u = mk(String(d.head) + String(d.code) + String(d.tail));
    w = new Worker(mk(String(d.prelude)));
    // The worker ends once (done, fail or syn): nothing after that is passed on, and the line of a syntax error is looked
    // for at most once (a second Worker on the same code), whatever the worker sends.
    let ended = false;
    w.onmessage = (m) => {
      if (ended) return;
      const x = m.data;
      if (x && (x.k === "done" || x.k === "fail" || x.k === "syn")) ended = true;
      if (!x || x.k !== "syn" || x.ln) { port.postMessage(x); return; }
      let told = false;
      const tell = (ln) => { if (told) return; told = true; port.postMessage({ k: "fail", syn: true, x: x.x, ln: ln, t: 0 }); };
      try {
        const c = new Worker(u);
        c.onerror = (e) => { e.preventDefault(); tell(e.lineno > 1 ? e.lineno - 1 : 0); c.terminate(); };
        setTimeout(() => { tell(0); c.terminate(); }, 1000);
      } catch (e) { tell(0); }
    };
    w.onerror = (e) => { e.preventDefault(); port.postMessage({ k: "fail", x: String(e.message || "Error"), ln: 0, t: 0 }); };
    w.postMessage({ u: u, input: String(d.input) });
  } catch (e) {
    port.postMessage({ k: "fail", x: "実行環境を起動できませんでした（" + String(e && e.name) + "）", ln: 0, t: 0 });
  }
};
</script>`;

const RAW_MAX = 1_000_000;
const TEXT_MAX = 4000;
/** No 「ready」 from the sandbox at all (blocked frames, a broken page): say so instead of 「実行中」 for ever. */
const BOOT_MS = 10_000;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v : '').slice(0, max);
const ms = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
const line = (v: unknown, lines: number): number => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= lines ? v : 0);
const LOG_KINDS: ReadonlySet<string> = new Set(['log', 'warn', 'err']);

/** One message from the sandbox, checked (anything else is dropped). Exported for the unit tests. */
export function readSandboxMessage(m: unknown, lines: number): Readonly<{ events: ScriptEvent[]; end: ScriptOutcome | null }> {
  if (!isObj(m)) return { events: [], end: null };
  if (m.k === 'clear') return { events: [{ k: 'clear' }], end: null };
  if (m.k === 'logs' && Array.isArray(m.a)) {
    const events: ScriptEvent[] = [];
    for (const x of m.a.slice(-200)) {
      if (!isObj(x) || typeof x.k !== 'string' || !LOG_KINDS.has(x.k)) continue;
      events.push({ k: x.k as 'log' | 'warn' | 'err', x: str(x.x, TEXT_MAX), t: ms(x.t) });
    }
    return { events, end: null };
  }
  if (m.k === 'done') {
    // The worker sends the value once (`raw`; null: undefined); `x` is what is shown, the same text.
    const raw = typeof m.raw === 'string' ? m.raw.slice(0, RAW_MAX) : null;
    return { events: [], end: { k: 'done', x: raw ?? str(m.x, RAW_MAX), raw, ty: str(m.ty, 20) || 'undefined', t: ms(m.t) } };
  }
  if (m.k === 'fail' || m.k === 'syn') {
    const syn = m.k === 'syn' || m.syn === true;
    return { events: [], end: { k: 'fail', x: str(m.x, TEXT_MAX) || 'Error', ln: line(m.ln, lines), ...(syn ? { syn: true } : {}), t: ms(m.t) } };
  }
  return { events: [], end: null };
}

export type SandboxHost = Readonly<{
  /** Where the hidden iframe goes (document.body). */
  mount: () => HTMLElement | null;
  doc: () => Document | null;
  now: () => number;
}>;

const browserHost: SandboxHost = {
  mount: () => (typeof document !== 'undefined' ? document.body : null),
  doc: () => (typeof document !== 'undefined' ? document : null),
  now: () => performance.now(),
};

function runIn(host: SandboxHost, req: ScriptRequest, on: (e: ScriptEvent) => void): ScriptRun {
  const started = host.now();
  // As JavaScript counts lines (an error's line can be after a CR, U+2028 or U+2029).
  const lines = req.code.split(/\r\n?|\n|\u2028|\u2029/).length;
  let frame: HTMLIFrameElement | null = null;
  let port: MessagePort | null = null;
  let boot: ReturnType<typeof setTimeout> | null = null;
  let finish: (o: ScriptOutcome) => void = () => { /* set below */ };
  let over = false;
  const close = (): void => {
    over = true;
    if (boot !== null) clearTimeout(boot);
    boot = null;
    try { port?.close(); } catch { /* closed */ }
    port = null;
    frame?.remove();
    frame = null;
  };
  const done = new Promise<ScriptOutcome>((ok) => {
    finish = (o) => { if (over) return; close(); ok(o); };
  });
  const fail = (x: string): void => { finish({ k: 'fail', x, ln: 0, t: Math.round(host.now() - started) }); };
  const doc = host.doc();
  const at = host.mount();
  if (!doc || !at || typeof MessageChannel === 'undefined') {
    fail('この環境ではスクリプトを実行できません');
    return { done, stop: close };
  }
  const f = doc.createElement('iframe');
  // Scripts only: no same origin (opaque "null"), no forms, popups, top navigation, downloads or modals.
  f.setAttribute('sandbox', 'allow-scripts');
  f.setAttribute('referrerpolicy', 'no-referrer');
  f.setAttribute('aria-hidden', 'true');
  f.setAttribute('tabindex', '-1');
  f.hidden = true;
  f.title = 'スクリプトの実行環境';
  f.srcdoc = BOOT;
  f.addEventListener('load', () => {
    if (over || !f.contentWindow) return;
    const ch = new MessageChannel();
    port = ch.port1;
    port.onmessage = (ev: MessageEvent) => {
      if (over) return;
      if (boot !== null) { clearTimeout(boot); boot = null; }
      const r = readSandboxMessage(ev.data, lines);
      for (const e of r.events) on(e);
      if (r.end) finish(r.end);
    };
    // The sandbox's origin is "null", so the target cannot be named; the frame was made here with our own srcdoc.
    f.contentWindow.postMessage({ prelude: PRELUDE, head: HEAD, code: req.code, tail: TAIL, input: req.input }, '*', [ch.port2]);
  }, { once: true });
  boot = setTimeout(() => { fail('実行環境を起動できませんでした'); }, BOOT_MS);
  frame = f;
  at.append(f);
  return { done, stop: close };
}

export function sandboxEngine(host: SandboxHost = browserHost): ScriptEngine {
  return { name: 'sandbox', run: (req, on) => runIn(host, req, on) };
}

/** P4e: the default engine of the app. */
export const SANDBOX_ENGINE: ScriptEngine = sandboxEngine();
