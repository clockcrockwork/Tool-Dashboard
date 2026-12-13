/**
 * AIチャットの記録・実行状態・操作（部品とテストで同じもの）. 登録の `run: 'request'`（要求実行、`RequestPhase`）.
 *
 * - 会話は非同期の記録の保存先 `<配置ID>:chat`（`shared/record.ts`）。保存するのは**できあがった発言**だけ。
 *   **「会話を保存」がオフなら空で保存する**（実装ガイド 6章「「会話を保存」がオフなら空で保存」）: オフにした時点で保存した会話を空にし、
 *   この画面の中の会話は残る（再読み込みで消える。仕様書 8章）。オフのまま開いたときに残っていた会話も、読んだ時点で空にする。
 *   見張りは部品ではなく実行管理の `runner.ts`（閉じている間・読み込み・元に戻す・別のタブでオフになっても消す。レビュー 2026-12-04 #29）。
 *   設定シートでオフにするときは、保存した会話があれば先に確かめる（`keepOffConfirm`、利用者の決定 U6）。
 *   保存する場合も最大60件。
 * - **生成途中の応答は保存しない**: 実行状態（`runtimeOf(d)`、`live`）にだけ持つ。できあがったとき・止めたとき（それまでの文）に
 *   会話に足す（プロトタイプ `aiStop` と同じく、止めた応答は短いまま残る）。失敗・中止・準備できなかったときは何も足さない。
 * - 入力中の文字（プロトタイプ `chatIn`）は保存しない一時状態。
 * - **Run は明示の操作だけ**（送信・Enter・例の依頼・もう一度答えさせる）。表示・配置・mount では答えさせない。
 * - 実行 ID・上限（`<配置ID>|limit`）・古い文を捨てるのは翻訳（`translate/status.ts`）と同じ。生成は同時に1つだけ（`localai/status.ts`）。
 * - P2 の版には実行部分が無いので、送った発言は残り、応答は出ない（段階 `noengine`。待つ状態を経ず、見本の応答を流さない）。
 */
import type { Dashboard } from '../../app/store/store';
import type { DialogSpec } from '../../app/store/types';
import { runtimeOf, type RequestPhase } from '../../app/runtime/runtime';
import { copyText } from '../../app/store/copy';
import { asyncRecord } from '../shared/record';
import { tempState } from '../shared/temp-state';
import { sendFromWidget } from '../share/status';
import { appendToMemo } from '../memo/append';
import { AI_LABEL } from '../localai/localai';
import { NO_ENGINE_TEXT } from '../localai/engine';
import { aiAvailable, aiForget, aiGenLimitMs, aiGenerate, aiOf, aiPrepare, aiStopGen } from '../localai/status';
import { CHAT_KEEP, CHAT_LOCKED, CHAT_MSG_LEN, addMsg, againFrom, chatRecord, readChat, restoreBefore, type ChatMsg, type ChatRec } from './chat';

export const chatKey = (id: string): string => id + ':chat';

export const chatRec = asyncRecord<ChatRec>({
  key: chatKey,
  initial: () => ({ msgs: [], keep: true }),
  read: readChat,
  write: chatRecord,
  lockedText: CHAT_LOCKED,
});

/** 「会話を保存」（既定オン）. */
export const keepOf = (d: Dashboard, id: string): boolean => d.cfgOf(id, 'keep') !== false;
export const msgsOf = (d: Dashboard, id: string): readonly ChatMsg[] => chatRec.peek(d, id).value.msgs;

/** Replaces the conversation; written as is, or empty when 「会話を保存」 is off. */
function put(d: Dashboard, id: string, msgs: readonly ChatMsg[]): void {
  chatRec.set(d, id, { msgs, keep: keepOf(d, id) });
}

/**
 * Opens the placement's conversation (the widget's setup). When 「会話を保存」 is off, a conversation still stored from before
 * is emptied once it has been read (it is not shown and not kept).
 */
const checked = new WeakMap<Dashboard, Set<string>>();
export function ensureChat(d: Dashboard, id: string): ReturnType<typeof chatRec.ensure> {
  const slot = chatRec.ensure(d, id);
  let seen = checked.get(d);
  if (!seen) { seen = new Set(); checked.set(d, seen); }
  if (!seen.has(id)) {
    seen.add(id);
    void chatRec.ready(d, id).then(() => {
      if (!keepOf(d, id) && !slot.locked && slot.value.msgs.length) put(d, id, []);
    });
  }
  return slot;
}

/** 「会話を保存」を変えた（設定）: on writes the conversation, off writes it empty (this session keeps it on screen). */
export function keepChanged(d: Dashboard, id: string): void {
  put(d, id, msgsOf(d, id));
}

/**
 * Makes the stored conversation follow 「会話を保存」 wherever the setting came from (the runner, `runner.ts`): off reads the
 * record first when it has not been read, then writes it empty, and removes it from the state kept before the last reading
 * (`forgetInBackup`); on writes what this session has (nothing to read).
 */
export function syncKeep(d: Dashboard, id: string): void {
  if (keepOf(d, id)) {
    if (msgsOf(d, id).length) keepChanged(d, id);
    return;
  }
  // The conversation kept before the last reading goes too: 「消した会話は元に戻せません」 (review 2026-12-10 #36).
  void d.forgetInBackup(chatKey(id));
  const slot = chatRec.ensure(d, id);
  void chatRec.ready(d, id).then(() => {
    if (!keepOf(d, id) && !slot.locked) put(d, id, slot.value.msgs);
  });
}

/**
 * 「会話を保存」をオフにする前の確かめ（利用者の決定 2026-12-04 U6）: the number of saved messages, read first. Null when
 * nothing is saved (turned off at once).
 */
export async function keepOffConfirm(d: Dashboard, id: string): Promise<DialogSpec | null> {
  const slot = chatRec.ensure(d, id);
  await chatRec.ready(d, id);
  const n = !keepOf(d, id) || slot.locked ? 0 : Math.min(CHAT_KEEP, slot.value.msgs.length);
  if (!n) return null;
  return {
    title: '保存した会話を消しますか',
    msg: '「会話を保存」をオフにすると、保存済みの会話（' + String(n) + '件）を消します。消した会話は元に戻せません。この画面の会話は再読み込みまで残ります。',
    two: true, okLabel: '消してオフにする', bad: true,
  };
}

// ---------------------------------------------------------------- 入力（保存しない）

export const chatDraft = tempState<string>(() => '');

// ---------------------------------------------------------------- 実行状態（保存しない）

export type ChatPhase = 'idle' | RequestPhase | 'noengine';
export type ChatRunState = Readonly<{
  phase: ChatPhase;
  run: number;
  /** 生成途中の応答（保存しない）. */
  live: string;
  /** Waiting for the model to be ready (「準備ができしだい答えます」). */
  wait: boolean;
  label: string;
}>;

const IDLE: ChatRunState = { phase: 'idle', run: 0, live: '', wait: false, label: AI_LABEL };

export function chatRunOf(d: Dashboard, id: string): ChatRunState {
  return runtimeOf(d).state<ChatRunState>(id, IDLE);
}
function setRun(d: Dashboard, id: string, s: ChatRunState): number {
  return runtimeOf(d).set(id, s);
}
function patch(d: Dashboard, id: string, run: number, o: Partial<ChatRunState>): boolean {
  const cur = chatRunOf(d, id);
  if (cur.run !== run) return false;
  setRun(d, id, { ...cur, ...o });
  return true;
}
/** This placement is generating now (the send button is the stop button). */
export const chatGenerating = (d: Dashboard, id: string): boolean => chatRunOf(d, id).phase === 'run' && aiOf(d).gen === id;

/** Ends the run; a non-empty answer (complete, or what was there when stopped) joins the conversation. */
function finish(d: Dashboard, id: string, run: number, phase: ChatPhase, answer: string): void {
  const cur = chatRunOf(d, id);
  if (cur.run !== run) return;
  runtimeOf(d).sched.cancel(id + '|limit');
  setRun(d, id, { ...cur, phase, live: '', wait: false });
  const t = answer.trim() ? answer.slice(0, CHAT_MSG_LEN) : '';
  if (t) put(d, id, addMsg(msgsOf(d, id), 'a', t));
}

function start(d: Dashboard, id: string, rid: number): void {
  if (chatRunOf(d, id).run !== rid) return;
  const turns = msgsOf(d, id).map(m => ({ r: m.r, t: m.t }));
  const len = String(d.cfgOf(id, 'len') ?? '普通');
  patch(d, id, rid, { wait: false, live: '' });
  const job = aiGenerate(d, id, { runId: rid, task: 'chat', turns, len }, (t) => {
    const cur = chatRunOf(d, id);
    if (cur.run !== rid || cur.phase !== 'run') return;
    patch(d, id, rid, { live: t });
  });
  if (!job) { finish(d, id, rid, 'fail', ''); return; }
  runtimeOf(d).sched.at(id + '|limit', d.now() + aiGenLimitMs(d, id), () => {
    const cur = chatRunOf(d, id);
    if (cur.run !== rid || cur.phase !== 'run') return;
    aiStopGen(d, id);
    finish(d, id, rid, 'limit', cur.live);
  });
  job.done.then((o) => {
    const cur = chatRunOf(d, id);
    if (cur.run !== rid || cur.phase !== 'run') return;
    if (o.k === 'done') finish(d, id, rid, 'done', o.x);
    else { finish(d, id, rid, 'fail', ''); d.toast('応答できませんでした', 'warn'); }
  }, () => {
    if (chatRunOf(d, id).run !== rid) return;
    finish(d, id, rid, 'fail', '');
    d.toast('応答できませんでした', 'warn');
  });
}

/**
 * 送る（プロトタイプ `chatAsk`）. 空・ほかの生成中は何もしない。発言を会話に足し、未準備なら準備を始めて「準備ができしだい答えます」を出し、
 * 使えるようになったら続けて答えさせる。実行部分が無い版では発言だけ残す。Returns the run ID (0: no run).
 */
export function chatAsk(d: Dashboard, id: string, q: string): number {
  const text = q.trim().slice(0, CHAT_MSG_LEN);
  if (!text || aiOf(d).gen) return 0;
  put(d, id, addMsg(msgsOf(d, id), 'u', text));
  chatDraft.set(d, id, '');
  if (!aiAvailable()) {
    // 実行部分が無い版: 発言は残し、応答は出さない（待つ状態を経ない）.
    setRun(d, id, { ...IDLE, phase: 'noengine' });
    d.toast(NO_ENGINE_TEXT, 'info');
    return 0;
  }
  const rid = setRun(d, id, { ...IDLE, phase: 'run', wait: true });
  setRun(d, id, { ...chatRunOf(d, id), run: rid });
  aiPrepare(d, {
    id,
    go: () => { start(d, id, rid); },
    drop: (why) => {
      const cur = chatRunOf(d, id);
      if (cur.run !== rid || cur.phase !== 'run') return;
      finish(d, id, rid, why === 'noengine' ? 'noengine' : why === 'cancel' ? 'cancel' : 'fail', '');
    },
  });
  return rid;
}

export function chatSend(d: Dashboard, id: string): number {
  return chatAsk(d, id, chatDraft.get(d, id));
}

/** 生成を止める（プロトタイプ `aiStop`）. それまでの応答は会話に残る. Waiting: the answer is not asked any more. */
export function chatStop(d: Dashboard, id: string): void {
  const cur = chatRunOf(d, id);
  if (cur.phase !== 'run') return;
  aiForget(d, id);
  aiStopGen(d, id);
  finish(d, id, cur.run, 'cancel', cur.live);
}

/** もう一度答えさせる（プロトタイプ `mg.again`）: 前の発言から聞き直す. */
export function chatAgain(d: Dashboard, id: string, msgId: number): void {
  if (aiOf(d).gen) return;
  const a = againFrom(msgsOf(d, id), msgId);
  if (!a) return;
  put(d, id, a.keep);
  chatAsk(d, id, a.q);
}

/** 新しい会話（元に戻す付き。戻すと前の会話がこの会話の前に戻り、そのあとの発言も残る）. */
export function chatNew(d: Dashboard, id: string): void {
  if (chatRunOf(d, id).phase === 'run') chatStop(d, id);
  const prev = msgsOf(d, id);
  put(d, id, []);
  chatDraft.set(d, id, '');
  if (prev.length) {
    d.toast('新しい会話にしました', 'info', {
      label: '元に戻す',
      fn: () => { put(d, id, restoreBefore(prev, msgsOf(d, id))); },
    });
  }
}

export function chatCopy(d: Dashboard, t: string): void {
  void copyText(d, t, '応答をコピーしました');
}
/** 応答を別の端末へ送る（受け渡しを通す。P2 は送らずに「未送信」で残す）. */
export function chatSendAway(d: Dashboard, t: string): void {
  void sendFromWidget(d, t);
}
/** 応答をメモに送る。`to`: the memo to add to (`MEMO_ID` when not given; the widget asks which with `choosePlacement`). */
export function chatToMemo(d: Dashboard, t: string, to?: string): void {
  appendToMemo(d, t, to);
}

/** Stories, the gallery and tests: a conversation and a run state as they are (nothing is generated). */
export function showChat(d: Dashboard, id: string, msgs: readonly ChatMsg[] | null, s?: Partial<ChatRunState>): void {
  if (msgs) chatRec.set(d, id, { msgs, keep: keepOf(d, id) });
  if (s) setRun(d, id, { ...IDLE, ...s });
}
