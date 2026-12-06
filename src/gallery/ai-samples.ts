/**
 * ローカルAI（P2e: 翻訳・AIチャット）の状態の見本: Storybook のストーリーと Design Pattern Gallery の12章で同じものを使う。
 * どれも見本の値を状態に入れて描くだけで、**ダウンロード・読み込み・生成はしない**（実行部分は P4）。
 * 状態は2つの軸: `noengine` はこの版（P2）の本当の状態（実行部分が無い。帯「この版ではローカルAIを使えません」）。ほかはモデルの軸の見本で、
 * 実行部分があるものとして帯を描く（`showAi` の `sample`）。訳文と応答は見本の文（プロトタイプの見本の文）で、実際のAIの答えではない。
 */
import type { Dashboard } from '../app/store/store';
import { aiOf, showAi } from '../widgets/localai/status';
import type { AiSt } from '../widgets/localai/localai';
import { showTr, type TrRunState } from '../widgets/translate/status';
import { showChat, type ChatRunState } from '../widgets/chat/status';
import { addMsg, type ChatMsg } from '../widgets/chat/chat';

export type AiState = 'noengine' | 'idle' | 'stopped' | 'dl' | 'load' | 'ready' | 'gen' | 'err' | 'nogpu';
export const AI_STATES: readonly AiState[] = ['noengine', 'idle', 'stopped', 'dl', 'load', 'ready', 'gen', 'err', 'nogpu'];

/** The shared band (翻訳・AIチャットで同じ). */
export function applyAi(d: Dashboard, s: AiState): void {
  const st: AiSt = s === 'stopped' || s === 'nogpu' || s === 'noengine' ? 'idle' : s === 'gen' ? 'ready' : s;
  if (s === 'nogpu') d.g.gs.aiEngine = 'GPU';
  showAi(d, { st, pct: s === 'dl' ? 0.45 : 0, noGpu: s === 'nogpu', have: s === 'stopped' || s === 'ready' || s === 'gen', sample: s !== 'noengine' });
}

/** プロトタイプの見本の訳文（`trRun` の「英語」・自然）. */
export const TR_SAMPLE_OUT = 'Tomorrow\'s meeting has been moved to 3 p.m. I\'ll share the materials in the morning.';

export function translateRun(s: AiState): Partial<TrRunState> {
  if (s === 'gen') return { phase: 'run', run: 1, out: TR_SAMPLE_OUT.slice(0, 32) };
  if (s === 'ready') return { phase: 'done', run: 1, out: TR_SAMPLE_OUT };
  if (s === 'noengine') return { phase: 'noengine' };
  return {};
}

const SAMPLE_CHAT: ChatMsg[] = [
  ['u', 'この文章を要約して'] as const,
  ['a', '要点は次の3つです。\n- 会議は15時からに変更\n- 資料は午前中に共有\n- 出欠は前日までに連絡'] as const,
].reduce<ChatMsg[]>((a, [r, t]) => addMsg(a, r, t), []);

export type ChatSample = 'empty' | 'talk' | 'gen' | 'wait' | 'noengine';
export function chatSample(s: ChatSample): { msgs: ChatMsg[]; run: Partial<ChatRunState> } {
  if (s === 'talk') return { msgs: SAMPLE_CHAT, run: {} };
  if (s === 'gen') return { msgs: addMsg(SAMPLE_CHAT, 'u', 'メールの返信を考えて'), run: { phase: 'run', run: 1, live: '返信の案です。\n\nご連絡ありがとう' } };
  if (s === 'wait') return { msgs: addMsg([], 'u', 'アイデアを3つ出して'), run: { phase: 'run', run: 1, wait: true } };
  if (s === 'noengine') return { msgs: addMsg([], 'u', 'アイデアを3つ出して'), run: { phase: 'noengine' } };
  return { msgs: [], run: {} };
}

export function applyTranslate(d: Dashboard, id: string, s: AiState): void {
  applyAi(d, s);
  showTr(d, id, translateRun(s));
  // 生成中の見本: この配置が生成していることにする（「止める」と流れる位置の印）. 何も生成しない.
  aiOf(d).gen = s === 'gen' ? id : null;
}
export function applyChat(d: Dashboard, id: string, s: ChatSample): void {
  const c = chatSample(s);
  showChat(d, id, c.msgs, c.run);
  if (s === 'gen') { applyAi(d, 'gen'); aiOf(d).gen = id; }
  if (s === 'noengine') applyAi(d, 'noengine');
}
