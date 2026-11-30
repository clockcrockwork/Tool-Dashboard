/**
 * AIチャットの純粋な計算と記録の形（プロトタイプ `chatSugg`・`chatTools`・`chatH`・`msgs`・`mg.again`、Main.dc.html `renderVals()`）.
 *
 * 記録（会話）は非同期の記録の保存先 `<配置ID>:chat`（`status.ts`）。保存するのは**できあがった発言だけ**で、生成途中の応答は
 * 実行状態（`runtimeOf(d)`）にだけある。「会話を保存」がオフなら空で保存する（実装ガイド 6章）。保存する場合も最大60件（仕様書 8章）。
 */
import type { RecRead } from '../shared/record';
import { isNum, isObj, isStr } from '../shared/guards';

export type ChatMsg = Readonly<{ id: number; r: 'u' | 'a'; t: string }>;
/** The slot's value: the conversation and whether it is kept (「会話を保存」, from the settings; not written). */
export type ChatRec = Readonly<{ msgs: readonly ChatMsg[]; keep: boolean }>;

export const CHAT_REC_V = 1;
/** 保存する場合も最大60件まで（仕様書 8章）. */
export const CHAT_KEEP = 60;
/** この画面の中で持つ件数（保存しない分を含む）. */
export const CHAT_MEM = 200;
/** 1つの発言の長さ（デザインに値が無いので決めた）. */
export const CHAT_MSG_LEN = 8000;
export const CHAT_LOCKED = '保存された会話を読めません。上書きせずに残しています';

/** 会話が空のときの例（押すとそのまま送る）. */
export const CHAT_SUGG: readonly string[] = ['この文章を要約して', 'メールの返信を考えて', 'アイデアを3つ出して'];
/** 入力補助の帯の定型の依頼（入力欄の先頭に入れる）. */
export const CHAT_TOOLS: readonly (readonly [string, string])[] = [
  ['要約', '次の文章を要約して：\n'], ['言い換え', '次の文章を言い換えて：\n'], ['箇条書きに', '次の内容を箇条書きにして：\n'], ['英訳', '次の文章を英訳して：\n'],
];

/** 定型の依頼を入力欄の先頭に入れる（前に入れた依頼の行は置き換える）. */
export const applyTool = (input: string, prefix: string): string => prefix + input.replace(/^[^\n]*：\n/, '');

/** 入力欄の高さ: 内容に合わせて最大120pxまで（仕様書 8章）. */
export const inputHeight = (input: string): number => Math.min(120, 44 + Math.max(0, input.split('\n').length - 1) * 20);

function pickMsg(x: unknown): ChatMsg | null {
  if (!isObj(x) || !isNum(x.id) || !Number.isInteger(x.id) || (x.r !== 'u' && x.r !== 'a') || !isStr(x.t) || !x.t) return null;
  return { id: x.id, r: x.r, t: x.t.slice(0, CHAT_MSG_LEN) };
}

/** Checks a stored conversation: unknown items and broken or duplicate messages dropped, the last 60 kept. */
export function readChat(raw: unknown): RecRead<ChatRec> {
  if (raw === undefined || raw === null) return { state: 'none' };
  if (!isObj(raw) || raw.v !== CHAT_REC_V || !Array.isArray(raw.msgs)) return { state: 'locked' };
  const ids = new Set<number>();
  const msgs: ChatMsg[] = [];
  for (const x of raw.msgs) {
    const m = pickMsg(x);
    if (!m || ids.has(m.id)) continue;
    ids.add(m.id);
    msgs.push(m);
  }
  return { state: 'ok', value: { msgs: msgs.slice(-CHAT_KEEP), keep: true } };
}

/** What is written: the last 60 messages, or nothing when 「会話を保存」 is off. */
export function chatRecord(r: ChatRec): { v: number; msgs: ChatMsg[] } {
  return { v: CHAT_REC_V, msgs: r.keep ? r.msgs.slice(-CHAT_KEEP).map(m => ({ id: m.id, r: m.r, t: m.t })) : [] };
}

export const nextMsgId = (msgs: readonly ChatMsg[]): number => msgs.reduce((n, m) => Math.max(n, m.id), 0) + 1;

/** Adds a message (the in-memory limit drops the oldest). */
export function addMsg(msgs: readonly ChatMsg[], r: 'u' | 'a', t: string): ChatMsg[] {
  return [...msgs, { id: nextMsgId(msgs), r, t: t.slice(0, CHAT_MSG_LEN) }].slice(-CHAT_MEM);
}

/**
 * 「もう一度答えさせる」: the user message before the answer `id` and the conversation before that message (the question is
 * asked again from there). Null when there is no question before it.
 */
export function againFrom(msgs: readonly ChatMsg[], id: number): { q: string; keep: ChatMsg[] } | null {
  const i = msgs.findIndex(m => m.id === id);
  for (let j = i - 1; j >= 0; j--) {
    const m = msgs[j];
    if (m?.r === 'u') return { q: m.t, keep: msgs.slice(0, j) };
  }
  return null;
}

/**
 * 「新しい会話」の「元に戻す」: the earlier conversation goes back before what was said since in the new one (`now`, which
 * started empty; those messages stay, numbered after the earlier ones).
 */
export function restoreBefore(prev: readonly ChatMsg[], now: readonly ChatMsg[]): ChatMsg[] {
  let n = nextMsgId(prev);
  const later = now.map(m => ({ ...m, id: n++ }));
  return [...prev, ...later].slice(-CHAT_MEM);
}

/** Index of the last answer (actions are shown under it only). */
export function lastAnswer(msgs: readonly ChatMsg[]): number {
  for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i]?.r === 'a') return i;
  return -1;
}
