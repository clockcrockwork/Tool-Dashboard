/**
 * ペアリング（P4g、仕様書 9章「ペアリングと端末の管理」、利用者の決定 2026-12-22「確認の絵文字を足す」「組ごとに鍵」）.
 *
 * 「この端末に表示」（以下 A）が6桁のコードを出し、「コードを入力」（以下 B）がそれを入れる。2台はコードから作った部屋
 * （`pair/<ハッシュ>`）で出会い、その場で作った ECDH の公開鍵を渡し合う。
 *
 *  1. B → A: B の公開鍵のハッシュ（`commit`）。B はまだ公開鍵を出さない。
 *  2. A → B: A の公開鍵と、A の ID・名前・種類。
 *  3. B → A: B の公開鍵と ID・名前・種類。A はハッシュと合うかを確かめる（合わなければやめる）。
 *  4. 両方に同じ4つの絵文字（`derivePair`）。人が見比べて「同じ」を押すと、2台の鍵で暗号化した `ok` を送る。両方の `ok` が
 *     そろったら、相手を保存する（鍵は取り出せない `CryptoKey`）。「違う」なら両方でやめる。
 *
 * コードの有効期限は5分（A）。中継がコードを総当たりで当てて間に入っても、絵文字は 2^-24 でしか合わない（`crypto.ts`）。
 */
import type { DeviceKind } from '../../../app/store/sheets';
import { commitOf, derivePair, newEcdh, pairCode, pairRoomOf, randomHex, seal, unseal, type Ecdh, type PairSecret } from './crypto';
import type { NetHost, Self, WsLike } from './link';
import { kindOk, NAME_MAX, type Peer } from './store';

export type PairStep = 'off' | 'wait' | 'join' | 'sas' | 'mine' | 'done' | 'fail';
export type PairView = {
  mode: 'show' | 'enter';
  st: PairStep;
  code: string;
  /** When the shown code was made (it lasts `PAIR_MS`). */
  at: number;
  sas: number[];
  /** The other device's name (from step 2/3). */
  other: string;
  msg: string;
};
export const PAIR_MS = 5 * 60_000;
/** How long B waits for A in the room. */
export const JOIN_MS = 8000;

export const PAIR_TEXT = Object.freeze({
  noRelay: '中継サーバーのURLを入れると、コードを出せます',
  noPeer: 'このコードの端末が見つかりません。相手の端末で出ているコードか、有効期限を確かめてください',
  lost: '中継サーバーとつながりません。URLと接続を確かめてください',
  differ: '絵文字が違ったので、つなぎませんでした。もう一度最初からやり直してください',
  theyDiffer: '相手の端末で「違う」が押されたので、つなぎませんでした',
  broken: '相手の端末とのやり取りが合わないので、やめました。もう一度最初からやり直してください',
  self: '同じ端末どうしはつなげません',
  expired: '期限切れ',
});

export type PairOpts = Readonly<{
  host: NetHost;
  base: string;
  self: Self;
  view: PairView;
  onDone: (p: Peer) => void;
}>;

type Other = { id: string; n: string; type: DeviceKind; pub: string };

/** One pairing attempt. `stop` ends it (closing the sheet, another mode, a new code). */
export class Pairing {
  private ws: WsLike | null = null;
  private mine: Ecdh | null = null;
  private secret: PairSecret | null = null;
  private other: Other | null = null;
  private commit = '';
  private okMine = false;
  private okTheirs = false;
  private over = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly o: PairOpts) {}

  private get v(): PairView { return this.o.view; }

  /** A: shows a new code and waits for B. */
  async show(): Promise<void> {
    const code = pairCode();
    Object.assign(this.v, { mode: 'show', st: 'wait', code, at: this.o.host.now(), sas: [], other: '', msg: '' });
    this.timer = setTimeout(() => { this.end('fail', PAIR_TEXT.expired); }, PAIR_MS);
    await this.join(code);
  }

  /** B: joins the room of `code`. */
  async enter(code: string): Promise<void> {
    Object.assign(this.v, { mode: 'enter', st: 'join', code, sas: [], other: '', msg: '確認しています…' });
    this.timer = setTimeout(() => { this.end('fail', PAIR_TEXT.noPeer); }, JOIN_MS);
    await this.join(code);
  }

  private async join(code: string): Promise<void> {
    this.mine = await newEcdh();
    if (this.over) return;
    const room = await pairRoomOf(code);
    let ws: WsLike;
    try { ws = this.o.host.ws(this.o.base.replace(/^http/, 'ws') + '/share/pair/' + room + '?d=' + randomHex(16)); } catch { this.end('fail', PAIR_TEXT.lost); return; }
    if (this.over) { try { ws.close(); } catch { /* gone */ } return; }
    this.ws = ws;
    ws.onmessage = (e) => { void this.onMsg(String(e.data)); };
    ws.onclose = () => { if (this.ws === ws && !this.over) this.end('fail', this.v.st === 'wait' || this.v.st === 'join' ? PAIR_TEXT.lost : PAIR_TEXT.broken); };
    ws.onerror = () => { /* onclose follows */ };
  }

  private say(m: Record<string, unknown>): void {
    try { this.ws?.send(JSON.stringify({ t: 'sig', c: JSON.stringify(m) })); } catch { /* closed: onclose ends it */ }
  }
  private card(): Record<string, unknown> {
    return { id: this.o.self.id, n: this.o.self.name, type: this.o.self.type, pub: this.mine?.pub ?? '' };
  }
  private readCard(m: Record<string, unknown>): Other | null {
    if (typeof m.id !== 'string' || !/^[0-9a-f]{32}$/.test(m.id) || typeof m.pub !== 'string') return null;
    return { id: m.id, n: typeof m.n === 'string' && m.n.trim() ? m.n.slice(0, NAME_MAX) : '端末', type: kindOk(m.type) ? m.type : 'pc', pub: m.pub };
  }

  private async onMsg(raw: string): Promise<void> {
    if (this.over || !this.mine) return;
    let m: Record<string, unknown>;
    try { m = JSON.parse(raw) as Record<string, unknown>; } catch { return; }
    const enter = this.v.mode === 'enter';
    if (m.t === 'here' || m.t === 'peer') {
      // B speaks first once A is there (its commitment only).
      if (m.on === true && enter && !this.commit) {
        this.commit = await commitOf(this.mine.pub);
        this.say({ k: 'commit', h: this.commit });
      }
      return;
    }
    if (m.t !== 'sig' || typeof m.c !== 'string') return;
    let p: Record<string, unknown>;
    try { p = JSON.parse(m.c) as Record<string, unknown>; } catch { return; }
    if (p.k === 'commit' && !enter && !this.commit && typeof p.h === 'string') {
      this.commit = p.h;
      this.say({ k: 'card', ...this.card() });
    } else if (p.k === 'card' && !this.other) {
      const other = this.readCard(p);
      if (!other) { this.fail(PAIR_TEXT.broken); return; }
      if (other.id === this.o.self.id) { this.fail(PAIR_TEXT.self); return; }
      if (!enter && (await commitOf(other.pub)) !== this.commit) { this.fail(PAIR_TEXT.broken); return; }
      if (enter) this.say({ k: 'card', ...this.card() });
      const s = await derivePair(this.mine, other.pub);
      if (!s) { this.fail(PAIR_TEXT.broken); return; }
      if (this.over) return;
      this.other = other;
      this.secret = s;
      clearTimeout(this.timer);
      Object.assign(this.v, { st: 'sas', sas: [...s.sas], other: other.n, msg: '' });
    } else if (p.k === 'ok' && this.secret && typeof p.c === 'string') {
      const ok = await unseal(this.secret.key, p.c);
      if (!ok || (ok as { id?: unknown }).id !== this.other?.id) { this.fail(PAIR_TEXT.broken); return; }
      this.okTheirs = true;
      this.finish();
    } else if (p.k === 'no') {
      this.end('fail', PAIR_TEXT.theyDiffer);
    }
  }

  /** 「同じ」. */
  async same(): Promise<void> {
    if (this.over || !this.secret || this.okMine) return;
    this.okMine = true;
    this.say({ k: 'ok', c: await seal(this.secret.key, { id: this.o.self.id }) });
    if (this.v.st === 'sas') this.v.st = 'mine';
    this.finish();
  }

  /** 「違う」. */
  differ(): void {
    if (this.over) return;
    this.say({ k: 'no' });
    this.end('fail', PAIR_TEXT.differ);
  }

  private finish(): void {
    if (!this.okMine || !this.okTheirs || !this.secret || !this.other || this.over) return;
    const peer: Peer = { id: this.other.id, n: this.other.n, type: this.other.type, room: this.secret.room, key: this.secret.key, at: this.o.host.now(), last: this.o.host.now() };
    this.end('done', '');
    this.o.onDone(peer);
  }

  private fail(msg: string): void {
    this.say({ k: 'no' });
    this.end('fail', msg);
  }

  private end(st: 'done' | 'fail', msg: string): void {
    if (this.over) return;
    this.over = true;
    clearTimeout(this.timer);
    const ws = this.ws;
    this.ws = null;
    try { ws?.close(); } catch { /* gone */ }
    Object.assign(this.v, { st, msg });
  }

  /** Ends it without a word (the sheet closed, another mode). */
  stop(): void {
    if (this.over) return;
    this.over = true;
    clearTimeout(this.timer);
    const ws = this.ws;
    this.ws = null;
    try { ws?.close(); } catch { /* gone */ }
    this.v.st = 'off';
  }
}
