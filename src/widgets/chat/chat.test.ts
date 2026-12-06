import { afterEach, describe, expect, it } from 'vitest';
import { Dashboard } from '../../app/store/store';
import { memoryStore } from '../../app/store/persist';
import { createRecords, memoryBackend } from '../../app/store/records';
import { REGISTRY } from '../../app/registry/registry';
import { reloadStops } from '../../app/store/overlays';
import { toastTexts } from '../../app/runtime/test-fixtures';
import { WIDGET_CFG_CONFIRM, WIDGET_DATA, WIDGET_RUNNERS } from '../index';
import { startRuntime } from '../../app/runtime/runtime';
import { NO_ENGINE_TEXT, resetAiEngine } from '../localai/engine';
import { aiOf, aiPrepare } from '../localai/status';
import { fakeAi, flush } from '../localai/test-engine';
import type { MemoData } from '../memo/data';
import { CHAT_KEEP, addMsg, againFrom, applyTool, chatRecord, inputHeight, lastAnswer, readChat, restoreBefore, type ChatMsg } from './chat';
import {
  chatAgain, chatAsk, chatDraft, chatGenerating, chatKey, chatNew, chatRec, chatRunOf, chatSend, chatStop, chatToMemo, ensureChat, keepChanged, msgsOf,
} from './status';

const NOW = new Date(2026, 10, 19, 10, 24, 36).getTime();
function dash(backend = memoryBackend()) {
  const records = createRecords(backend);
  const d = new Dashboard({ store: memoryStore(), dataDefs: WIDGET_DATA, now: () => NOW, records, setTimeout: () => 0 });
  return { d, backend, records };
}
async function open(d: Dashboard, id = 'chat'): Promise<void> {
  ensureChat(d, id);
  await chatRec.ready(d, id);
  await flush();
}
async function ready(backend = memoryBackend()) {
  const f = fakeAi();
  const x = dash(backend);
  await open(x.d);
  aiPrepare(x.d);
  f.preps[0]?.end({ k: 'ready' });
  await flush();
  return { f, ...x };
}
const msgs = (...t: [ChatMsg['r'], string][]): ChatMsg[] => t.reduce<ChatMsg[]>((a, [r, x]) => addMsg(a, r, x), []);

afterEach(() => { resetAiEngine(); });

describe('AIチャット: 計算と記録の形', () => {
  it('定型の依頼は先頭に入れ、前の依頼の行は置き換える。入力欄は最大120pxまで伸びる', () => {
    expect(applyTool('', '次の文章を要約して：\n')).toBe('次の文章を要約して：\n');
    expect(applyTool('次の文章を要約して：\n本文', '次の文章を英訳して：\n')).toBe('次の文章を英訳して：\n本文');
    expect(inputHeight('')).toBe(44);
    expect(inputHeight('a\nb')).toBe(64);
    expect(inputHeight('1\n2\n3\n4\n5\n6')).toBe(120);
  });
  it('もう一度答えさせる: the question before the answer and the conversation before it; 新しい会話の元に戻す', () => {
    const m = msgs(['u', 'q1'], ['a', 'a1'], ['u', 'q2'], ['a', 'a2']);
    expect(lastAnswer(m)).toBe(3);
    expect(againFrom(m, m[3]?.id ?? 0)).toEqual({ q: 'q2', keep: m.slice(0, 2) });
    expect(againFrom(msgs(['a', 'x']), 1)).toBeNull();
    const later = msgs(['u', 'new']);
    expect(restoreBefore(m, later).map(x => [x.id, x.t])).toEqual([[1, 'q1'], [2, 'a1'], [3, 'q2'], [4, 'a2'], [5, 'new']]);
  });
  it('reads a stored conversation: unknown fields, broken and duplicate messages dropped, the last 60 kept; another version is locked', () => {
    const raw = { v: 1, msgs: [{ id: 1, r: 'u', t: 'hi', live: true }, { id: 1, r: 'a', t: 'dup' }, { id: 2, r: 'x', t: 'bad' }, { id: 3, r: 'a', t: '' }, { id: 4, r: 'a', t: 'ok' }], extra: 1 };
    expect(readChat(raw)).toEqual({ state: 'ok', value: { msgs: [{ id: 1, r: 'u', t: 'hi' }, { id: 4, r: 'a', t: 'ok' }], keep: true } });
    expect(readChat(null)).toEqual({ state: 'none' });
    expect(readChat({ v: 2, msgs: [] })).toEqual({ state: 'locked' });
    const many = Array.from({ length: 70 }, (_v, i) => ({ id: i + 1, r: 'u', t: String(i) }));
    const r = readChat({ v: 1, msgs: many });
    expect(r.state === 'ok' && r.value.msgs.length).toBe(CHAT_KEEP);
  });
  it('writes at most 60 messages, and nothing when 「会話を保存」 is off', () => {
    const m = Array.from({ length: 70 }, (_v, i): ChatMsg => ({ id: i + 1, r: 'u', t: String(i) }));
    expect(chatRecord({ msgs: m, keep: true }).msgs).toHaveLength(60);
    expect(chatRecord({ msgs: m, keep: false })).toEqual({ v: 1, msgs: [] });
  });
  it('registry: 人前では隠す on, request run, n:dl, 会話を保存 on by default', () => {
    expect(REGISTRY.chat).toMatchObject({ priv: true, run: 'request', net: 'dl', multi: false });
    expect(REGISTRY.chat?.f.find(x => x.k === 'keep')?.d).toBe(true);
  });
});

describe('AIチャット: 実行（要求実行・実行 ID）', () => {
  it('P2: no engine — the message stays, no reply and no waiting (no sample reply)', async () => {
    const { d } = dash();
    await open(d);
    chatDraft.set(d, 'chat', 'こんにちは');
    expect(chatSend(d, 'chat')).toBe(0);
    expect(chatRunOf(d, 'chat')).toMatchObject({ phase: 'noengine', wait: false, live: '' });
    expect(chatDraft.get(d, 'chat')).toBe('');
    expect(reloadStops(d)).toEqual([]);
    expect(toastTexts(d)).toContain(NO_ENGINE_TEXT);
    expect(msgsOf(d, 'chat').map(m => [m.r, m.t])).toEqual([['u', 'こんにちは']]);
  });
  it('waiting for the model (engine present): 「準備ができしだい答えます」 and ローカルAI in the reload list', async () => {
    fakeAi();
    const { d } = dash();
    await open(d);
    chatAsk(d, 'chat', 'q');
    expect(chatRunOf(d, 'chat')).toMatchObject({ phase: 'run', wait: true, label: 'ローカルAI' });
    expect(reloadStops(d)).toEqual(['ローカルAI']);
  });
  it('streams the answer; it joins the conversation when complete. 生成途中の応答は保存しない', async () => {
    const { f, d, backend, records } = await ready();
    d.setCfg('chat', 'len', '短め');
    chatAsk(d, 'chat', 'この文章を要約して');
    const g = f.gens[0];
    if (!g) throw new Error('no generation');
    expect(g.req).toEqual({ runId: chatRunOf(d, 'chat').run, task: 'chat', turns: [{ r: 'u', t: 'この文章を要約して' }], len: '短め' });
    g.on('要点は');
    expect(chatRunOf(d, 'chat').live).toBe('要点は');
    expect(chatGenerating(d, 'chat')).toBe(true);
    await records.settled();
    expect(JSON.stringify(backend.map.get(chatKey('chat')))).not.toContain('要点は');
    g.end({ k: 'done', x: '要点は次の3つです。' });
    await flush();
    await records.settled();
    expect(msgsOf(d, 'chat').map(m => m.t)).toEqual(['この文章を要約して', '要点は次の3つです。']);
    expect(backend.map.get(chatKey('chat'))).toEqual({ v: 1, msgs: [{ id: 1, r: 'u', t: 'この文章を要約して' }, { id: 2, r: 'a', t: '要点は次の3つです。' }] });
    expect(chatRunOf(d, 'chat')).toMatchObject({ phase: 'done', live: '' });
  });
  it('止める keeps the answer so far (like the prototype); what arrives later is dropped', async () => {
    const { f, d } = await ready();
    chatAsk(d, 'chat', 'q');
    f.gens[0]?.on('途中');
    chatStop(d, 'chat');
    expect(f.gens[0]?.stopped).toBe(true);
    f.gens[0]?.on('途中のあと');
    f.gens[0]?.end({ k: 'done', x: '全部' });
    await flush();
    expect(msgsOf(d, 'chat').map(m => m.t)).toEqual(['q', '途中']);
    expect(chatRunOf(d, 'chat').phase).toBe('cancel');
    expect(aiOf(d).gen).toBeNull();
  });
  it('a failed answer adds nothing; sending is refused while another placement generates', async () => {
    const { f, d } = await ready();
    chatAsk(d, 'chat', 'q');
    f.gens[0]?.end({ k: 'fail', x: 'oom' });
    await flush();
    expect(msgsOf(d, 'chat').map(m => m.t)).toEqual(['q']);
    expect(toastTexts(d)).toContain('応答できませんでした');
    aiOf(d).gen = 'translate';
    expect(chatAsk(d, 'chat', 'again')).toBe(0);
    expect(msgsOf(d, 'chat')).toHaveLength(1);
  });
  it('もう一度答えさせる asks the question again from there', async () => {
    const { f, d } = await ready();
    chatAsk(d, 'chat', 'q1');
    f.gens[0]?.end({ k: 'done', x: 'a1' });
    await flush();
    const a = msgsOf(d, 'chat')[1];
    chatAgain(d, 'chat', a?.id ?? 0);
    expect(msgsOf(d, 'chat').map(m => m.t)).toEqual(['q1']);
    expect(f.gens).toHaveLength(2);
    expect(f.gens[1]?.req).toMatchObject({ turns: [{ r: 'u', t: 'q1' }] });
  });
});

describe('AIチャット: 会話を保存（実装ガイド 6章「オフなら空で保存」）', () => {
  it('off: the stored conversation is emptied at once; the conversation stays on screen until a reload', async () => {
    const backend = memoryBackend();
    const { f, d, records } = await ready(backend);
    chatAsk(d, 'chat', '秘密の相談');
    f.gens[0]?.end({ k: 'done', x: '秘密の答え' });
    await flush();
    await records.settled();
    expect(JSON.stringify(backend.map.get(chatKey('chat')))).toContain('秘密の相談');
    d.setCfg('chat', 'keep', false);
    keepChanged(d, 'chat');
    await records.settled();
    expect(backend.map.get(chatKey('chat'))).toEqual({ v: 1, msgs: [] });
    expect(msgsOf(d, 'chat')).toHaveLength(2);
    // New messages are not written either.
    chatAsk(d, 'chat', 'もう1つ');
    await records.settled();
    expect(backend.map.get(chatKey('chat'))).toEqual({ v: 1, msgs: [] });
    // After a reload the conversation is gone.
    const e = dash(backend);
    e.d.setCfg('chat', 'keep', false);
    await open(e.d);
    expect(msgsOf(e.d, 'chat')).toEqual([]);
  });
  it('turned off while the chat is not open (reading a file, undo, another tab): the runner empties the stored conversation (レビュー 2026-12-04 #29)', async () => {
    const backend = memoryBackend({ [chatKey('chat')]: { v: 1, msgs: [{ id: 1, r: 'u', t: '前の会話' }, { id: 2, r: 'a', t: '前の答え' }] } });
    const { d, records } = dash(backend);
    const stop = startRuntime(d, WIDGET_RUNNERS);
    await records.settled();
    // On: nothing is read at start.
    expect(backend.map.get(chatKey('chat'))).toMatchObject({ msgs: [{ t: '前の会話' }, { t: '前の答え' }] });
    // A setting written from outside the settings sheet (no widget mounted, no sheet).
    d.setCfg('chat', 'keep', false);
    await flush();
    await records.settled();
    expect(backend.map.get(chatKey('chat'))).toEqual({ v: 1, msgs: [] });
    // Back on: what this session has is written again.
    d.setCfg('chat', 'keep', true);
    await records.settled();
    expect(backend.map.get(chatKey('chat'))).toMatchObject({ msgs: [{ t: '前の会話' }, { t: '前の答え' }] });
    stop();
  });
  it('starting with 「会話を保存」 off and a conversation still stored: emptied at start, without opening the chat', async () => {
    const backend = memoryBackend({ [chatKey('chat')]: { v: 1, msgs: [{ id: 1, r: 'u', t: '残っていた会話' }] } });
    const { d, records } = dash(backend);
    d.setCfg('chat', 'keep', false);
    const stop = startRuntime(d, WIDGET_RUNNERS);
    await flush();
    await records.settled();
    expect(backend.map.get(chatKey('chat'))).toEqual({ v: 1, msgs: [] });
    stop();
  });
  it('the settings sheet asks first (利用者の決定 U6): 「保存済みの会話（N件）を消します」, nothing asked when nothing is saved', async () => {
    const backend = memoryBackend({ [chatKey('chat')]: { v: 1, msgs: [{ id: 1, r: 'u', t: 'a' }, { id: 2, r: 'a', t: 'b' }, { id: 3, r: 'u', t: 'c' }] } });
    const { d } = dash(backend);
    const ask = WIDGET_CFG_CONFIRM.chat;
    expect(ask).toBeDefined();
    const spec = await ask?.(d, 'chat', 'keep', false);
    expect(spec).toMatchObject({ title: '保存した会話を消しますか', two: true, bad: true, okLabel: '消してオフにする' });
    expect(spec?.msg).toContain('保存済みの会話（3件）を消します');
    // Undo cannot bring the conversation back, so the confirmation says so and the change is not undone (review 2026-12-05 #29).
    expect(spec?.msg).toContain('消した会話は元に戻せません');
    expect(await ask?.(d, 'chat', 'keep', true)).toBeNull();
    expect(await ask?.(d, 'chat', 'len', '短め')).toBeNull();
    const empty = dash().d;
    expect(await ask?.(empty, 'chat', 'keep', false)).toBeNull();
  });
  it('opening with 「会話を保存」 off empties a conversation still stored from before (not shown, not kept)', async () => {
    const backend = memoryBackend({ [chatKey('chat')]: { v: 1, msgs: [{ id: 1, r: 'u', t: '前の会話' }] } });
    const { d, records } = dash(backend);
    d.setCfg('chat', 'keep', false);
    await open(d);
    await records.settled();
    expect(msgsOf(d, 'chat')).toEqual([]);
    expect(backend.map.get(chatKey('chat'))).toEqual({ v: 1, msgs: [] });
  });
  it('on: a reload reads the conversation; it is not in the section nor the export', async () => {
    const backend = memoryBackend();
    const { f, d, records } = await ready(backend);
    chatAsk(d, 'chat', 'q');
    f.gens[0]?.end({ k: 'done', x: 'a' });
    await flush();
    await records.settled();
    expect(d.data.chat).toBeUndefined();
    expect(d.exportJson()).not.toContain('"a"');
    const e = dash(backend);
    await open(e.d);
    expect(msgsOf(e.d, 'chat').map(m => m.t)).toEqual(['q', 'a']);
  });
  it('another version is kept as is (not read, not written over)', async () => {
    const backend = memoryBackend({ [chatKey('chat')]: { v: 9, msgs: 'future' } });
    const { d, records } = dash(backend);
    await open(d);
    chatAsk(d, 'chat', 'q');
    await records.settled();
    expect(backend.map.get(chatKey('chat'))).toEqual({ v: 9, msgs: 'future' });
    expect(toastTexts(d)).toContain('保存された会話を読めません。上書きせずに残しています');
  });
  it('新しい会話 and its 元に戻す: the earlier conversation comes back before the new messages', async () => {
    const { f, d } = await ready();
    chatAsk(d, 'chat', 'q1');
    f.gens[0]?.end({ k: 'done', x: 'a1' });
    await flush();
    chatNew(d, 'chat');
    expect(msgsOf(d, 'chat')).toEqual([]);
    chatAsk(d, 'chat', 'q2');
    d.ui.toasts.find(x => x.text === '新しい会話にしました')?.act?.fn();
    expect(msgsOf(d, 'chat').map(m => m.t)).toEqual(['q1', 'a1', 'q2']);
  });
  it('応答をメモに送る adds it at the end of the memo', async () => {
    const { d } = await ready();
    chatToMemo(d, '応答');
    expect(d.dataOf<MemoData>('memo').text.endsWith('\n\n応答')).toBe(true);
  });
});
