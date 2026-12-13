/**
 * スクリプト (script) の計算. Prototype: Main.dc.html `scripts` (D()), `jsTok()`, `jsLinesOf()`, `jsUsesInput()`, `jsKey()`, `js` in
 * `renderVals()`; 仕様書 12章.
 *
 * ここにあるのは表示のための字句解析（色分けと、コードが `input` を使うかの判定）と、記録・状態の文の計算だけ。**コードを実行しない**
 * （実行は `engine.ts` の境界の向こう。実行環境は #16 で決める）。
 *
 * 記録（実装ガイド 6章 `scripts` `scrSel`）: スクリプトの並び（ID・名前・コード・ショートカット・入力の取り方・手入力の文字）と選んでいるもの。
 * 大きくなるので非同期の記録の保存先（IndexedDB、`<配置ID>:scripts`）に置く。実行の結果・ログ・経過は保存しない（runtime、`status.ts`）。
 */
import { isObj, isStr } from '../shared/guards';
import type { RecRead } from '../shared/record';

export type ScriptSrc = 'man' | 'sel' | 'clip';
export type ScriptKey = `Alt+${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`;
export type ScriptItem = { id: string; n: string; key: ScriptKey | null; src: ScriptSrc; man: string; code: string };
export type ScriptsRec = { items: ScriptItem[]; sel: string | null };

export const SCRIPTS_REC_V = 1;
export const SCRIPTS_MAX = 50;
export const SCRIPT_NAME_LEN = 24;
export const SCRIPT_CODE_LEN = 100_000;
export const SCRIPT_MAN_LEN = 20_000;
export const SCRIPTS_LOCKED = '保存されたスクリプトを読めません。上書きせずに残しています';
export const NEW_CODE = '// input に入力の文字が入ります\nreturn input;\n';

/** プロトタイプ `D()` の `scripts`（`scrSel: 'sc1'`）. */
/** The samples of a second or later スクリプト placement: no shortcuts, so Alt+1 / Alt+2 still run the first one's (P3e). */
export function initialScriptsNoKeys(): ScriptsRec {
  const r = initialScripts();
  return { ...r, items: r.items.map(x => ({ ...x, key: null })) };
}

export function initialScripts(): ScriptsRec {
  return {
    sel: 'sc1',
    items: [
      { id: 'sc1', n: '大文字に', key: 'Alt+1', src: 'sel', man: '', code: '// 選んだ文字を大文字にして返す\nreturn input.toUpperCase();\n' },
      { id: 'sc2', n: 'JSON整形', key: 'Alt+2', src: 'clip', man: '', code: '// クリップボードのJSONを整えて返す\nconst data = JSON.parse(input);\nconsole.log(\'キーの数:\', Object.keys(data).length);\nreturn JSON.stringify(data, null, 2);\n' },
      { id: 'sc5', n: 'URLを分解', key: null, src: 'man', man: 'https://example.com/search?q=liquid+glass&lang=ja', code: '// URLのクエリを1行ずつに分ける\nconst url = new URL(input.trim());\nconsole.log(\'ホスト\', url.host);\nreturn [...url.searchParams].map(([k, v]) => k + \' = \' + v).join(\'\\n\');\n' },
      { id: 'sc3', n: '時間のかかる例', key: null, src: 'man', man: '', code: '// 3秒かかる処理（強制停止を試す）\nconst end = Date.now() + 3000;\nlet n = 0;\nwhile (Date.now() < end) {\n  n++;\n}\nconsole.log(\'回数\', n);\nif (n > 1e6) console.warn(\'100万回を超えました\');\nreturn n;\n' },
      { id: 'sc4', n: 'エラーの例', key: null, src: 'man', man: '', code: '// 書き間違いがあると、その行に印が付きます\nconst items = [\'a\', \'b\', \'c\'];\nconsole.log(\'件数\', items.length);\nreturn items.map((x) => x.toUpperCase()).join(sep);\n' },
    ],
  };
}

const KEYS: readonly ScriptKey[] = ['Alt+1', 'Alt+2', 'Alt+3', 'Alt+4', 'Alt+5', 'Alt+6', 'Alt+7', 'Alt+8', 'Alt+9'];
const SRCS: readonly ScriptSrc[] = ['man', 'sel', 'clip'];

function pickItem(x: unknown): ScriptItem | null {
  if (!isObj(x) || !isStr(x.id) || !x.id || x.id.length > 40 || !isStr(x.code)) return null;
  return {
    id: x.id,
    n: isStr(x.n) ? x.n.slice(0, SCRIPT_NAME_LEN) : 'スクリプト',
    key: KEYS.includes(x.key as ScriptKey) ? x.key as ScriptKey : null,
    // The prototype treats a missing source as the clipboard (`sc.src || 'clip'`).
    src: SRCS.includes(x.src as ScriptSrc) ? x.src as ScriptSrc : 'clip',
    man: isStr(x.man) ? x.man.slice(0, SCRIPT_MAN_LEN) : '',
    code: x.code.slice(0, SCRIPT_CODE_LEN),
  };
}

/** Checks a stored record: unknown items dropped, duplicate IDs and shortcut keys removed (the later one loses its key). */
export function readScripts(raw: unknown): RecRead<ScriptsRec> {
  if (raw === undefined || raw === null) return { state: 'none' };
  if (!isObj(raw) || raw.v !== SCRIPTS_REC_V || !Array.isArray(raw.items)) return { state: 'locked' };
  const ids = new Set<string>();
  const keys = new Set<string>();
  const items: ScriptItem[] = [];
  for (const x of raw.items) {
    const it = pickItem(x);
    if (!it || ids.has(it.id)) continue;
    ids.add(it.id);
    if (it.key && keys.has(it.key)) it.key = null;
    if (it.key) keys.add(it.key);
    items.push(it);
    if (items.length >= SCRIPTS_MAX) break;
  }
  const sel = isStr(raw.sel) && ids.has(raw.sel) ? raw.sel : (items[0]?.id ?? null);
  return { state: 'ok', value: { items, sel } };
}

export function scriptsRecord(r: ScriptsRec): { v: number } & ScriptsRec {
  return { v: SCRIPTS_REC_V, items: r.items.map(x => ({ ...x })), sel: r.sel };
}

/** The selected script (else the first; prototype `scCur`). */
export function current(r: ScriptsRec): ScriptItem | null {
  return r.items.find(x => x.id === r.sel) ?? r.items[0] ?? null;
}

/** 「＋」: a new script named 「スクリプトN」 (manual input), selected. */
export function addScript(r: ScriptsRec, id: string): ScriptsRec {
  if (r.items.length >= SCRIPTS_MAX) return r;
  const it: ScriptItem = { id, n: 'スクリプト' + String(r.items.length + 1), key: null, src: 'man', man: '', code: NEW_CODE };
  return { items: [...r.items, it], sel: id };
}

export function updateScript(r: ScriptsRec, id: string, o: Partial<Omit<ScriptItem, 'id'>>): ScriptsRec {
  return { ...r, items: r.items.map(x => (x.id === id ? { ...x, ...o } : x)) };
}

/**
 * ショートカットの切り替え: なし → Alt+1 … Alt+9 → なし. Keys other scripts use are skipped, and `taken` (keys of the other
 * スクリプト placements, P3e: one key runs one script).
 */
export function nextKey(r: ScriptsRec, id: string, taken: readonly ScriptKey[] = []): ScriptKey | null {
  const cur = r.items.find(x => x.id === id);
  if (!cur) return null;
  const used = [...taken, ...r.items.filter(x => x.id !== id && x.key).map(x => x.key)];
  const opts: (ScriptKey | null)[] = [null, ...KEYS.filter(k => !used.includes(k))];
  return opts[(opts.indexOf(cur.key) + 1) % opts.length] ?? null;
}

/** The script a key event runs (Alt + digit by position, `KeyboardEvent.code`; never with Ctrl/⌘ or while composing). */
export function scriptForKey(r: ScriptsRec, e: Readonly<{ altKey: boolean; ctrlKey: boolean; metaKey: boolean; isComposing?: boolean; code: string }>): ScriptItem | null {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.isComposing || !/^Digit[1-9]$/.test(e.code)) return null;
  return r.items.find(x => x.key === 'Alt+' + e.code.slice(5)) ?? null;
}

// ---------------------------------------------------------------- 字句解析（色分け。実行はしない）

export type Tok = { c: 'ws' | 'jc' | 'js' | 'jn' | 'jk' | 'jb' | 'jf' | 'id' | 'p'; t: string };

const KW = /^(?:const|let|var|function|return|if|else|for|while|do|break|continue|switch|case|default|new|delete|typeof|instanceof|in|of|try|catch|finally|throw|class|extends|super|this|async|await|yield|import|export|void|with|static|get|set)$/;
const LIT = /^(?:true|false|null|undefined|NaN|Infinity)$/;
const BI = /^(?:console|Math|JSON|Date|Object|Array|String|Number|Boolean|Promise|RegExp|Map|Set|Intl|sleep|input|parseInt|parseFloat|encodeURIComponent|decodeURIComponent|atob|btoa|crypto|TextEncoder|TextDecoder|URL|URLSearchParams)$/;
const PUNCT = /^(?:=>|\.\.\.|\?\?=|\?\?|\?\.|===|!==|==|!=|\*\*=|\*\*|\+\+|--|&&=|\|\|=|&&|\|\||<<=|>>>=|>>>|>>=|<<|>>|<=|>=|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|[\s\S])/;

/** JavaScript tokens for the colouring (prototype `jsTok`; regex vs division by the token before, nested `${}` counted). */
export function jsTok(src: string): Tok[] {
  const toks: Tok[] = [];
  const ts: number[] = [];
  const n = src.length;
  let i = 0;
  let prev: Tok | null = null;
  const push = (c: Tok['c'], t: string): void => { const tk = { c, t }; toks.push(tk); if (c !== 'ws' && c !== 'jc') prev = tk; };
  const tmpl = (from: number): void => {
    let j = from;
    while (j < n) {
      const ch = src[j];
      if (ch === '\\') { j += 2; continue; }
      if (ch === '`') { push('js', src.slice(i, j + 1)); i = j + 1; return; }
      if (ch === '$' && src[j + 1] === '{') { push('js', src.slice(i, j + 2)); i = j + 2; ts.push(0); return; }
      j++;
    }
    push('js', src.slice(i)); i = n;
  };
  const reOk = (): boolean => {
    const p: Tok | null = prev;
    return !p || (p.c === 'p' && !/^(?:\)|\]|\}|\+\+|--)$/.test(p.t)) || (p.c === 'jk' && /^(?:return|typeof|case|do|else|in|of|new|delete|void|throw|instanceof|yield|await)$/.test(p.t));
  };
  while (i < n) {
    const c = src[i] ?? '';
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { let j = i + 1; while (j < n && /[ \t\n\r]/.test(src[j] ?? '')) j++; push('ws', src.slice(i, j)); i = j; continue; }
    if (c === '/' && src[i + 1] === '/') { let j = src.indexOf('\n', i); if (j < 0) j = n; push('jc', src.slice(i, j)); i = j; continue; }
    if (c === '/' && src[i + 1] === '*') { let j = src.indexOf('*/', i + 2); j = j < 0 ? n : j + 2; push('jc', src.slice(i, j)); i = j; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      if (src[j] === c) j++;
      push('js', src.slice(i, Math.min(j, n))); i = Math.min(j, n); continue;
    }
    if (c === '`') { tmpl(i + 1); continue; }
    if (c === '}' && ts.length && ts[ts.length - 1] === 0) { ts.pop(); tmpl(i + 1); continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^(?:0[xXbBoO][0-9a-fA-F_]+|\d[\d_]*\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)n?/.exec(src.slice(i, i + 64));
      const t = m ? m[0] : c;
      push('jn', t); i += t.length; continue;
    }
    if (/[A-Za-z_$À-￿]/.test(c)) {
      const t = (/^[A-Za-z0-9_$À-￿]+/.exec(src.slice(i, i + 128)) ?? [c])[0];
      const p = prev as Tok | null;
      const dot = !!p && (p.t === '.' || p.t === '?.');
      let cls: Tok['c'] = 'id';
      if (!dot && KW.test(t)) cls = 'jk';
      else if (!dot && LIT.test(t)) cls = 'jn';
      else if (!dot && BI.test(t)) cls = 'jb';
      else if (/^\s*\(/.test(src.slice(i + t.length, i + t.length + 16))) cls = 'jf';
      push(cls, t); i += t.length; continue;
    }
    if (c === '/' && reOk()) {
      let j = i + 1, inC = false;
      while (j < n && src[j] !== '\n') {
        const ch = src[j];
        if (ch === '\\') { j += 2; continue; }
        if (ch === '[') inC = true;
        else if (ch === ']') inC = false;
        else if (ch === '/' && !inC) break;
        j++;
      }
      if (src[j] === '/') { j++; while (j < n && /[a-z]/.test(src[j] ?? '')) j++; push('js', src.slice(i, j)); i = j; continue; }
    }
    const t = (PUNCT.exec(src.slice(i, i + 4)) ?? [c])[0];
    if (ts.length && t === '{') ts[ts.length - 1] = (ts[ts.length - 1] ?? 0) + 1;
    if (ts.length && t === '}') ts[ts.length - 1] = (ts[ts.length - 1] ?? 0) - 1;
    push('p', t); i += t.length;
  }
  return toks;
}

export type LineSeg = { c: string; t: string };

/** The coloured lines (prototype `jsLinesOf`): whitespace, punctuation and names have no class. */
export function jsLines(code: string): LineSeg[][] {
  const lines: LineSeg[][] = [[]];
  for (const tk of jsTok(code)) {
    const c = tk.c === 'ws' || tk.c === 'p' || tk.c === 'id' ? '' : tk.c;
    tk.t.split('\n').forEach((part, k) => {
      if (k > 0) lines.push([]);
      if (!part) return;
      const ln = lines[lines.length - 1] as LineSeg[];
      const last = ln[ln.length - 1];
      if (last && last.c === c) last.t += part; else ln.push({ c, t: part });
    });
  }
  return lines;
}

/** The code reads `input` (the built-in name, not a property): only then is an input taken (仕様書 12章「書き方の約束」). */
export function usesInput(code: string): boolean {
  return jsTok(code).some(t => t.c === 'jb' && t.t === 'input');
}

// ---------------------------------------------------------------- コード欄のキー（字下げ）

export type Edit = Readonly<{ value: string; a: number; b: number }>;

/**
 * Tab / Shift+Tab / Enter in the code field (prototype `jsKey`): 2-space indent (all selected lines), outdent, and Enter keeping
 * the indent (one level deeper after `{` `(` `[`). Null: the key is not handled here.
 */
export function codeKey(key: string, shift: boolean, v: string, a: number, b: number): Edit | null {
  const ls = v.lastIndexOf('\n', a - 1) + 1;
  if (key === 'Tab') {
    if (shift) {
      const blk = v.slice(ls, b), nb = blk.replace(/^ {1,2}/gm, '');
      const first = (/^ {1,2}/.exec(blk) ?? [''])[0].length;
      return { value: v.slice(0, ls) + nb + v.slice(b), a: Math.max(ls, a - first), b: Math.max(ls, b - (blk.length - nb.length)) };
    }
    if (a !== b && v.slice(a, b).includes('\n')) {
      const blk = v.slice(ls, b), nb = blk.replace(/^/gm, '  ');
      return { value: v.slice(0, ls) + nb + v.slice(b), a: a + 2, b: b + (nb.length - blk.length) };
    }
    return { value: v.slice(0, a) + '  ' + v.slice(b), a: a + 2, b: a + 2 };
  }
  if (key === 'Enter' && !shift) {
    const line = v.slice(ls, a);
    const ind = (/^[ \t]*/.exec(line) ?? [''])[0] + (/[{[(]\s*$/.test(line) ? '  ' : '');
    return { value: v.slice(0, a) + '\n' + ind + v.slice(b), a: a + 1 + ind.length, b: a + 1 + ind.length };
  }
  return null;
}

/** The start and end of line `n` (1-based) — 「4行目へ」 selects it. */
export function lineRange(code: string, n: number): [number, number] {
  const ls = code.split('\n');
  let off = 0;
  for (let i = 0; i < Math.min(n - 1, ls.length); i++) off += (ls[i] ?? '').length + 1;
  return [off, off + (ls[n - 1] ?? '').length];
}

// ---------------------------------------------------------------- 文

/** +120ms / +1.20s (prototype `msF`). */
export const msF = (ms: number): string => (ms < 1000 ? String(Math.round(ms)) + 'ms' : (ms / 1000).toFixed(ms < 10000 ? 2 : 1) + 's');
/** 12ミリ秒 / 1.20秒 (prototype `secJ`). */
export const secJ = (ms: number): string => (ms < 1000 ? String(Math.round(ms)) + 'ミリ秒' : (ms / 1000).toFixed(ms < 10000 ? 2 : 1) + '秒');

const TY: Readonly<Record<string, string>> = { string: '文字列', number: '数値', boolean: '真偽値', object: 'オブジェクト', array: '配列', null: 'null', undefined: '値なし' };
/** 結果の種類（「文字列・12文字」）. */
export function resultMeta(ty: string, raw: string | null): string {
  return (TY[ty] ?? ty) + (ty === 'string' ? '・' + String((raw ?? '').length) + '文字' : '');
}

/** What the input row says before running (仕様書 12章「入力」). */
export function inputNote(uses: boolean, src: ScriptSrc, selPv: string): string {
  if (!uses) return '';
  if (src === 'sel') {
    if (!selPv) return 'ページの中の文字を選んでから実行します';
    const head = selPv.length > 28 ? selPv.slice(0, 28).replace(/\s+/g, ' ') + '…' : selPv.replace(/\s+/g, ' ');
    return '「' + head + '」' + String(selPv.length) + '文字';
  }
  return src === 'clip' ? '実行するときにクリップボードを読みます' : '';
}

/** 上限（設定「実行時間の上限」）in ms; null: なし. */
export function limitMs(v: unknown): number | null {
  return ({ '5秒': 5000, '10秒': 10000, '60秒': 60000 } as Readonly<Record<string, number>>)[String(v)] ?? (v === 'なし' ? null : 10000);
}
