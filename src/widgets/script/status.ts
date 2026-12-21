/**
 * スクリプトの記録・実行状態・操作（部品とテストで同じもの）. 登録の `run: 'request'`（要求実行、`RequestPhase`）。
 *
 * - 記録（スクリプトの並びと選んでいるもの）は非同期の記録の保存先 `<配置ID>:scripts`（`shared/record.ts`）。
 * - 実行状態（段階・ログ・結果・エラー・経過・前回の入力）は Dashboard の実行管理 `runtimeOf(d)` に置き、保存しない（実装ガイド 6章
 *   「スクリプトの実行結果」）。再読み込みで消える。部品の unmount・外す・画面の移動・前面表示では止めない（止めるのは強制停止と完了だけ）。
 * - **Run は明示の操作だけ**（▶・Ctrl/⌘+Enter・Alt+数字・同じ入力で再実行）。表示・配置・mount で動かさない。
 * - 実行 ID: Run のたびに `runtimeOf(d).set` で新しい ID を取り、状態の `run` に持つ。エンジンから遅れて届いたログ・結果は、今の `run` と
 *   違えば捨てる（強制停止・やり直しのあと）。
 * - 上限（設定「実行時間の上限」）は Dashboard の `Scheduler` の期限（`<配置ID>|limit`）。過ぎたらエンジンを止めて「時間切れ」。
 * - 実行は `engine.ts` の境界の向こう（アプリは `sandbox.ts`、別の realm。P4e）。
 * - **確かめていないコードは実行しない**（`trust.ts`、#16 の受け入れ条件）: ▶・再実行は中身を見せる確かめる画面を出し、「実行する」で
 *   覚えてから実行する。Alt+数字は確かめたものだけが対象（確かめていないものはキーを奪わず、何もしない）。
 */
import type { Dashboard } from '../../app/store/store';
import { runtimeOf, type RequestPhase } from '../../app/runtime/runtime';
import { askPerm, SCRIPT_CLIP_ASK } from '../../app/runtime/permission';
import { copyText, writeClipboard } from '../../app/store/copy';
import { kindOf } from '../../app/registry/instances';
import { asyncRecord } from '../shared/record';
import { tempState } from '../shared/temp-state';
import { clipDevice } from '../clip/device';
import { scriptEngine, type ScriptLog, type ScriptOutcome } from './engine';
import { checkTrust, confirmCode, noteEdit, trustNow } from './trust';
import {
  SCRIPTS_LOCKED, addScript, current, initialScripts, initialScriptsNoKeys, limitMs, nextKey, readScripts, scriptForKey, scriptsRecord, updateScript, usesInput,
  type ScriptItem, type ScriptKey, type ScriptsRec, type ScriptSrc,
} from './script';

export const scriptsKey = (id: string): string => id + ':scripts';

export const scriptsRec = asyncRecord<ScriptsRec>({
  key: scriptsKey,
  initial: (_now, id) => (id === 'script' ? initialScripts() : initialScriptsNoKeys()),
  read: readScripts,
  write: scriptsRecord,
  lockedText: SCRIPTS_LOCKED,
});

export const scriptsOf = (d: Dashboard, id: string): ScriptsRec => scriptsRec.peek(d, id).value;

// ---------------------------------------------------------------- ショートカット（複数置いたとき、P3e）

/** Script placements on screen now (their widget is mounted and listens to the keys). */
const keyed = new WeakMap<Dashboard, Set<string>>();
export function listenKeys(d: Dashboard, id: string, on: boolean): void {
  let s = keyed.get(d);
  if (!s) { s = new Set(); keyed.set(d, s); }
  if (on) s.add(id); else s.delete(id);
}
/**
 * The placement a shortcut runs in when several have a script on that key (each new one starts with Alt+1 and Alt+2): the one
 * with the focus inside, else the first in board order. One key press runs one script.
 */
export function keyOwner(d: Dashboard, e: Parameters<typeof scriptForKey>[1], focus: Element | null): string | null {
  const ids = d.g.order.filter(x => keyed.get(d)?.has(x) && hotScript(d, x, e));
  const inside = focus?.closest('[data-wid]')?.getAttribute('data-wid') ?? null;
  return inside !== null && ids.includes(inside) ? inside : ids[0] ?? null;
}
/** The script a shortcut runs in this placement: only code written or confirmed on this device (#16 (2)). */
export function hotScript(d: Dashboard, id: string, e: Parameters<typeof scriptForKey>[1]): ScriptItem | null {
  const sc = scriptForKey(scriptsOf(d, id), e);
  return sc && trustNow(id, sc.id, sc.code) === true ? sc : null;
}
const put = (d: Dashboard, id: string, r: ScriptsRec): void => { scriptsRec.set(d, id, r); };

// ---------------------------------------------------------------- 確かめる（P4e）

export const TRUST_ASK_MSG = 'この端末で書いたものではないコードです（読み込んだデータなど）。中身を確かめてから実行してください。'
  + '「実行する」を押すと、この端末で確かめたコードとして覚え、次からはそのまま実行します。';

/** What JavaScript ends a line with (a `//` comment stops there): CR LF, CR, LF, U+2028, U+2029. */
const JS_EOL = /\r\n?|\n|\u2028|\u2029/;

/**
 * The code as the confirmation shows it, so what is read is what runs:
 * - characters that change how the text looks without being seen (bidirectional controls, zero-width ones, the BOM;
 *   "Trojan Source") are written out as ⟦U+202E⟧;
 * - line ends that JavaScript knows but the box does not show as one (a lone CR, U+2028, U+2029) are written out as ⟦CR⟧
 *   and really break the line there (else the rest of a line could look like part of a `//` comment and still run);
 * - a long run of blank lines (3 or more) becomes one line ⟦空行×60⟧, and a long run of spaces (any kind but line ends:
 *   tabs, U+3000, U+00A0…; 24 or more) ⟦空白×400⟧, so code cannot be pushed out of the box (below or to the right) without
 *   it showing.
 */
export function visibleCode(code: string): string {
  return code
    .replace(/\r\n/g, '\n')
    .replace(/[\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, c => '⟦U+' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0') + '⟧')
    .replace(/[\r\u2028\u2029]/g, c => (c === '\r' ? '⟦CR⟧' : c === '\u2028' ? '⟦U+2028⟧' : '⟦U+2029⟧') + '\n')
    .replace(/\n(?:[^\S\n]*\n){3,}/g, m => '\n⟦空行×' + String(m.split('\n').length - 2) + '⟧\n')
    .replace(/[^\S\n]{24,}/g, m => '⟦空白×' + String(m.length) + '⟧');
}

const SRC_NOTE: Readonly<Record<ScriptSrc, string>> = {
  clip: 'クリップボード（「実行する」のあとに読みます）', sel: 'ページで選んだ文字', man: '手で入れた文字',
};
/**
 * Under the code in the confirmation: how long it is (lines as JavaScript counts them) and what it is given
 * (「12 行・830 文字・入力: クリップボード（…）」).
 */
export function codeFacts(sc: Pick<ScriptItem, 'code' | 'src'>): string {
  const lines = sc.code.replace(new RegExp('(?:' + JS_EOL.source + ')$'), '').split(JS_EOL).length;
  return String(lines) + ' 行・' + String(Array.from(sc.code).length) + ' 文字・入力: ' + (usesInput(sc.code) ? SRC_NOTE[sc.src] : 'なし');
}

/** Looks at the scripts' code once their record is here, so a shortcut knows at once whether it may run them. */
export function primeTrust(d: Dashboard, id: string): void {
  for (const x of scriptsOf(d, id).items) if (trustNow(id, x.id, x.code) === null) void checkTrust(id, x.id, x.code);
}

/**
 * Runs `go` when `sc` may run without asking; otherwise shows its code first (「実行する」 remembers it as confirmed). When
 * the code changed while this was being found out, nothing runs (the next Run looks again).
 */
function gate(d: Dashboard, id: string, sc: ScriptItem, go: () => void): void {
  const same = (): boolean => scriptsOf(d, id).items.find(x => x.id === sc.id)?.code === sc.code;
  const ask = (): void => {
    d.confirm({
      title: '「' + sc.n + '」を実行しますか', msg: TRUST_ASK_MSG, code: visibleCode(sc.code), codeNote: codeFacts(sc), two: true, okLabel: '実行する',
      onOk: () => {
        if (!same()) return;
        confirmCode(id, sc.id, sc.code);
        go();
      },
    });
  };
  const now = trustNow(id, sc.id, sc.code);
  if (now === true) { go(); return; }
  if (now === false) { ask(); return; }
  void checkTrust(id, sc.id, sc.code).then((ok) => {
    if (!same()) return;
    if (ok) go(); else ask();
  });
}

// ---------------------------------------------------------------- 実行状態（保存しない）

/** 段階: 要求実行の `RequestPhase`（`fail` 例外、`cancel` 強制停止、`limit` 時間切れ）＋ 待機・入力なし・準備中（実行環境が無い）. */
export type ScriptPhase = 'idle' | RequestPhase | 'noin' | 'pending';
export type ScriptJob = Readonly<{ id: string; input: string; inSrc: string; via: 'btn' | 'key' }>;
export type ScriptRunState = Readonly<{
  phase: ScriptPhase;
  /** Run ID of this run (0: none). Results of another run are dropped. */
  run: number;
  /** The script it ran (prototype `scrRunId`). */
  of: string | null;
  logs: readonly ScriptLog[];
  res: Readonly<{ x: string; raw: string | null; ty: string }> | null;
  err: Readonly<{ x: string; ln: number }> | null;
  /** 入力を取得できなかった理由. */
  inErr: string;
  /** Start time (d.now()) and the elapsed time once it ended. */
  started: number;
  el: number;
  /** 前回の入力（同じ入力で再実行）. */
  last: ScriptJob | null;
  /** What a reload stops while `phase: 'run'` (`runtimeOf(d).busy()`, 利用者の決定 2026-11-30). */
  label: string;
}>;

const IDLE: ScriptRunState = { phase: 'idle', run: 0, of: null, logs: [], res: null, err: null, inErr: '', started: 0, el: 0, last: null, label: 'スクリプトの実行' };
const LOG_MAX = 200;
const LOG_LEN = 4000;

/** Placements' engine runs (to stop them); not reactive, not saved. */
const handles = new WeakMap<Dashboard, Map<string, { run: number; stop: () => void }>>();
function handleMap(d: Dashboard): Map<string, { run: number; stop: () => void }> {
  let m = handles.get(d);
  if (!m) { m = new Map(); handles.set(d, m); }
  return m;
}

export function runOf(d: Dashboard, id: string): ScriptRunState {
  return runtimeOf(d).state<ScriptRunState>(id, IDLE);
}
function setRun(d: Dashboard, id: string, s: ScriptRunState): number {
  return runtimeOf(d).set(id, s);
}
/** Changes the state only if `run` is still the current run (a stale callback does nothing). */
function patch(d: Dashboard, id: string, run: number, o: Partial<ScriptRunState>): boolean {
  const cur = runOf(d, id);
  if (cur.run !== run) return false;
  setRun(d, id, { ...cur, ...o });
  return true;
}

function kill(d: Dashboard, id: string): void {
  const h = handleMap(d).get(id);
  handleMap(d).delete(id);
  runtimeOf(d).sched.cancel(id + '|limit');
  if (h) { try { h.stop(); } catch { /* gone */ } }
}

const nameOf = (d: Dashboard, id: string, sid: string | null): string => scriptsOf(d, id).items.find(x => x.id === sid)?.n ?? 'スクリプト';

/** 「開く」 of a shortcut's toast: select the script and go to the widget (or use it without placing). */
export function scriptOpen(d: Dashboard, id: string, sid: string): void {
  put(d, id, { ...scriptsOf(d, id), sel: sid });
  d.openWidget(id);
}

function ended(d: Dashboard, id: string, run: number, job: ScriptJob, o: ScriptOutcome): void {
  const cur = runOf(d, id);
  if (cur.run !== run || cur.phase !== 'run') return;
  handleMap(d).delete(id);
  runtimeOf(d).sched.cancel(id + '|limit');
  const nm = nameOf(d, id, job.id);
  const open = { label: '開く', fn: () => { scriptOpen(d, id, job.id); } };
  if (o.k === 'done') {
    patch(d, id, run, { phase: 'done', el: o.t, res: { x: o.x, raw: o.raw, ty: o.ty } });
    if (job.via !== 'key') return;
    if (o.raw === null) { d.toast(nm + '：完了', 'ok'); return; }
    const raw = o.raw;
    void writeClipboard(raw).then((ok) => {
      if (ok) d.toast(nm + '：結果をコピーしました', 'ok');
      else d.toast(nm + '：結果ができました', 'info', { label: 'コピー', fn: () => { void copyText(d, raw, '結果をコピーしました'); } });
    });
  } else if (o.k === 'fail') {
    patch(d, id, run, { phase: 'fail', el: o.t, err: { x: o.x, ln: o.ln } });
    if (job.via === 'key') d.toast(nm + '：' + (o.ln ? String(o.ln) + '行目で' : '') + 'エラー', 'warn', open);
  } else {
    patch(d, id, run, { phase: 'pending', el: d.now() - cur.started, err: { x: o.x, ln: 0 } });
    if (job.via === 'key') d.toast(nm + '：スクリプトの実行は準備中です', 'warn', open);
  }
}

/** Runs `job` (prototype `scrExec`): a new run ID, the limit as a deadline, logs and the end only for this run. */
export function execJob(d: Dashboard, id: string, job: ScriptJob, limit: number | null): number {
  const sc = scriptsOf(d, id).items.find(x => x.id === job.id);
  if (!sc) return 0;
  kill(d, id);
  const started = d.now();
  const pre: ScriptLog[] = job.inSrc ? [{ k: 'info', x: '入力: ' + job.inSrc + '（' + String(job.input.length) + '文字）', t: 0 }] : [];
  const rid = setRun(d, id, { ...IDLE, phase: 'run', of: job.id, logs: pre, started, last: job });
  // The run ID kept in the state (logs replace the state, which gives a new runtime ID each time).
  setRun(d, id, { ...runOf(d, id), run: rid });
  const h = scriptEngine().run({ runId: rid, code: sc.code, input: job.input, limitMs: limit }, (e) => {
    const cur = runOf(d, id);
    if (cur.run !== rid || cur.phase !== 'run') return;
    if (e.k === 'clear') { patch(d, id, rid, { logs: [] }); return; }
    patch(d, id, rid, { logs: [...cur.logs, { k: e.k, x: e.x.slice(0, LOG_LEN), t: e.t }].slice(-LOG_MAX) });
  });
  handleMap(d).set(id, { run: rid, stop: h.stop });
  if (limit) {
    runtimeOf(d).sched.at(id + '|limit', started + limit, (now) => {
      const cur = runOf(d, id);
      if (cur.run !== rid || cur.phase !== 'run') return;
      kill(d, id);
      patch(d, id, rid, { phase: 'limit', el: now - started, err: { x: '時間切れ: ' + String(limit / 1000) + '秒で止めました（上限は設定で変更）', ln: 0 } });
      if (job.via === 'key') d.toast(nameOf(d, id, job.id) + '：時間切れで止めました', 'warn', { label: '開く', fn: () => { scriptOpen(d, id, job.id); } });
    });
  }
  h.done.then((o) => { ended(d, id, rid, job, o); }, (e: unknown) => {
    ended(d, id, rid, job, { k: 'fail', x: e instanceof Error ? e.name + ': ' + e.message : String(e), ln: 0, t: d.now() - started });
  });
  return rid;
}

/** 強制停止 (prototype `scrStop`). */
export function scriptStop(d: Dashboard, id: string): void {
  const cur = runOf(d, id);
  if (cur.phase !== 'run') return;
  kill(d, id);
  setRun(d, id, { ...cur, phase: 'cancel', el: d.now() - cur.started, run: 0 });
}

function noInput(d: Dashboard, id: string, sid: string, msg: string): void {
  kill(d, id);
  setRun(d, id, { ...IDLE, phase: 'noin', of: sid, inErr: msg, last: runOf(d, id).last });
}

// ---------------------------------------------------------------- 入力

/** 最後に選んだ文字（プロトタイプ `_lastSel`。スクリプトのコード欄と手入力欄の中の選択は使わない）. Not saved. */
const lastSel = tempState<string>(() => '');
export const selectedText = (d: Dashboard): string => lastSel.get(d, '');
export function noteSelection(d: Dashboard, t: string): void {
  if (t && t !== lastSel.get(d, '')) lastSel.set(d, '', t);
}

type Got = Readonly<{ ok: true; text: string; src: string }> | Readonly<{ ok: false; msg: string }>;

function inputOf(sc: ScriptItem, sel: string): Got | 'clip' {
  if (!usesInput(sc.code)) return { ok: true, text: '', src: '' };
  if (sc.src === 'man') return { ok: true, text: sc.man, src: '手入力' };
  if (sc.src === 'sel') return sel ? { ok: true, text: sel, src: '選んだ文字' } : { ok: false, msg: '文字が選ばれていません' };
  return 'clip';
}

async function readClip(): Promise<Got> {
  let t: string;
  try { t = await clipDevice().read(); } catch { return { ok: false, msg: 'クリップボードを読めません' }; }
  return t ? { ok: true, text: t, src: 'クリップボード' } : { ok: false, msg: 'クリップボードが空です' };
}

const limitOf = (d: Dashboard, id: string): number | null => limitMs(d.cfgOf(id, 'limit'));

/**
 * ▶ 実行 (prototype `scrBtn`; 実行中は強制停止). The clipboard is read through the shared permission request (`askPerm`, card
 * 「クリップボードを読みますか？」 with 「手入力にする」); reading it is the request.
 */
export function scriptRun(d: Dashboard, id: string): void {
  const r = scriptsOf(d, id);
  const sc = current(r);
  if (!sc) return;
  if (runOf(d, id).phase === 'run') { scriptStop(d, id); return; }
  gate(d, id, sc, () => { runWithInput(d, id, sc); });
}

function runWithInput(d: Dashboard, id: string, sc: ScriptItem): void {
  const got = inputOf(sc, selectedText(d));
  if (got !== 'clip') {
    if (!got.ok) { noInput(d, id, sc.id, got.msg); return; }
    execJob(d, id, { id: sc.id, input: got.text, inSrc: got.src, via: 'btn' }, limitOf(d, id));
    return;
  }
  const toMan = (): void => { setSource(d, id, sc.id, 'man'); };
  askPerm(d, id, 'clipboard', {
    copy: SCRIPT_CLIP_ASK,
    request: async () => {
      const c = await readClip();
      if (!c.ok) {
        if (c.msg === 'クリップボードを読めません') return false;
        noInput(d, id, sc.id, c.msg);
        return true;
      }
      execJob(d, id, { id: sc.id, input: c.text, inSrc: c.src, via: 'btn' }, limitOf(d, id));
      return true;
    },
    alt: toMan,
    noAlt: toMan,
  });
}

/**
 * Alt+数字 (prototype `scrHot`): the selection at the moment of the key (`sel`), the clipboard read at once. When the input
 * cannot be taken, the same text as a toast with 「開く」.
 */
export async function scriptHot(d: Dashboard, id: string, sc: ScriptItem, sel: string): Promise<void> {
  if (trustNow(id, sc.id, sc.code) !== true) return;
  let got = inputOf(sc, sel || selectedText(d));
  if (got === 'clip') got = await readClip();
  if (!got.ok) {
    noInput(d, id, sc.id, got.msg);
    d.toast(sc.n + '：' + got.msg, 'warn', { label: '開く', fn: () => { scriptOpen(d, id, sc.id); } });
    return;
  }
  execJob(d, id, { id: sc.id, input: got.text, inSrc: got.src, via: 'key' }, limitOf(d, id));
}

/** 同じ入力で再実行 (prototype `scrRerun`). */
export function scriptRerun(d: Dashboard, id: string): void {
  const j = runOf(d, id).last;
  const sc = j ? scriptsOf(d, id).items.find(x => x.id === j.id) : undefined;
  if (!j || !sc) return;
  gate(d, id, sc, () => { execJob(d, id, { id: j.id, input: j.input, inSrc: j.inSrc ? j.inSrc + '・前回と同じ' : '', via: 'btn' }, limitOf(d, id)); });
}

/** 出力を消す (the run goes on if running). */
export function scriptClear(d: Dashboard, id: string): void {
  const cur = runOf(d, id);
  setRun(d, id, { ...cur, logs: [], res: null, err: null, phase: cur.phase === 'run' ? 'run' : 'idle' });
}

// ---------------------------------------------------------------- 記録の操作

export function selectScript(d: Dashboard, id: string, sid: string): void {
  put(d, id, { ...scriptsOf(d, id), sel: sid });
}
export function addNew(d: Dashboard, id: string): string {
  const sid = 's' + d.now().toString(36) + String(scriptsOf(d, id).items.length);
  put(d, id, addScript(scriptsOf(d, id), sid));
  return sid;
}
export function editScript(d: Dashboard, id: string, sid: string, o: Partial<Omit<ScriptItem, 'id'>>): void {
  const prev = scriptsOf(d, id).items.find(x => x.id === sid)?.code;
  put(d, id, updateScript(scriptsOf(d, id), sid, o));
  const next = scriptsOf(d, id).items.find(x => x.id === sid)?.code;
  // Written on this device: trust follows from the code before (code from elsewhere stays unconfirmed until 「実行する」).
  if (prev !== undefined && next !== undefined && prev !== next) noteEdit(id, sid, prev, next);
}
export function setSource(d: Dashboard, id: string, sid: string, src: ScriptSrc): void {
  editScript(d, id, sid, { src });
  if (runOf(d, id).phase === 'noin') setRun(d, id, { ...runOf(d, id), phase: 'idle', inErr: '' });
}
export function cycleKey(d: Dashboard, id: string, sid: string): void {
  editScript(d, id, sid, { key: nextKey(scriptsOf(d, id), sid, keysOfOthers(d, id)) });
}
/** Keys the other スクリプト placements use (their records as read here; one not read yet counts with its samples). */
function keysOfOthers(d: Dashboard, id: string): ScriptKey[] {
  return d.g.order.filter(x => x !== id && kindOf(x) === 'script')
    .flatMap(x => scriptsOf(d, x).items.map(it => it.key).filter((k): k is ScriptKey => k !== null));
}

/** このスクリプトを削除: stops its run; 「元に戻す」 puts back only this script at its place (later edits stay). */
export function deleteScript(d: Dashboard, id: string, sid: string): void {
  const r = scriptsOf(d, id);
  const at = r.items.findIndex(x => x.id === sid);
  const gone = r.items[at];
  if (!gone) return;
  const cur = runOf(d, id);
  if (cur.phase === 'run' && cur.of === sid) scriptStop(d, id);
  const rest = r.items.filter(x => x.id !== sid);
  put(d, id, { items: rest, sel: rest[0]?.id ?? null });
  d.toast('「' + gone.n + '」を削除しました', 'info', {
    label: '元に戻す',
    fn: () => {
      const now = scriptsOf(d, id);
      if (now.items.some(x => x.id === gone.id)) return;
      const items = [...now.items];
      // The key may have been given to another script meanwhile: then it comes back without it.
      const back = now.items.some(x => x.key && x.key === gone.key) ? { ...gone, key: null } : gone;
      items.splice(Math.min(at, items.length), 0, back);
      put(d, id, { items, sel: gone.id });
    },
  });
}

/** 結果をコピー. */
export function copyResult(d: Dashboard, id: string): void {
  const raw = runOf(d, id).res?.raw;
  if (raw !== null && raw !== undefined) void copyText(d, raw, '結果をコピーしました');
}

/** Stories and tests: show a run state as is (no engine runs). */
export function showRun(d: Dashboard, id: string, s: Partial<ScriptRunState>): void {
  kill(d, id);
  setRun(d, id, { ...IDLE, ...s });
}
