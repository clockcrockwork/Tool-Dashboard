/**
 * 受け渡しの暗号（P4g、利用者の決定 2026-12-22「組ごとに鍵」「確認の絵文字を足す」、実装ガイド「受け渡し」: 鍵はブラウザ標準の
 * 暗号機能で作り、書き出しに含めない）.
 *
 * - **ペアリング**: 2台がその場で ECDH（P-256）の鍵を作って公開鍵を渡し合い、同じ秘密を作る。そこから HKDF で
 *   (1) 2台の鍵（AES-GCM 256、取り出せない `CryptoKey`）(2) 部屋の名前（中継が見るのはこれだけ）(3) 確認の絵文字 4つ を作る。
 *   コードを入れた側は、先に自分の公開鍵のハッシュ（`commitOf`）を送り、相手の公開鍵を受け取ってから自分の公開鍵を出す。
 *   こうすると、中継が間に入っても鍵を選び直して絵文字をそろえることができず、合う見込みは 1 回あたり 2^-24。
 * - **中身**: AES-GCM（毎回新しい 12 バイトの IV）。中継・WebRTC のどちらを通るときも同じ暗号文。
 */

const enc = new TextEncoder();
const dec = new TextDecoder();
const subtle = (): SubtleCrypto => globalThis.crypto.subtle;

export function b64u(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64u(s: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[\w-]*$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch { return null; }
}
const hex = (b: ArrayBuffer): string => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');

export async function sha256Hex(s: string): Promise<string> {
  return hex(await subtle().digest('SHA-256', enc.encode(s)));
}

/** A random id (hex). */
export function randomHex(bytes: number): string {
  const b = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}

/** A 6-digit pairing code (uniform, from the browser's random numbers). */
export function pairCode(): string {
  const b = new Uint32Array(1);
  for (;;) {
    globalThis.crypto.getRandomValues(b);
    const v = b[0] ?? 0;
    if (v < 4_294_000_000) return String(100000 + (v % 900000));
  }
}

/** The pairing room of a code (the relay sees only this). */
export const pairRoomOf = (code: string): Promise<string> => sha256Hex('lgd-pair:' + code);
/** The tag of this device in a room (the relay tells its sockets apart from the other device's; differs per room). */
export const tagOf = async (selfId: string, room: string): Promise<string> => (await sha256Hex('lgd-tag:' + selfId + ':' + room)).slice(0, 32);
/** The commitment to a public key (sent before seeing the other key). */
export const commitOf = (pub: string): Promise<string> => sha256Hex('lgd-commit:' + pub);

export type Ecdh = Readonly<{ priv: CryptoKey; pub: string }>;
export async function newEcdh(): Promise<Ecdh> {
  const kp = await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const raw = new Uint8Array(await subtle().exportKey('raw', kp.publicKey));
  return { priv: kp.privateKey, pub: b64u(raw) };
}

/**
 * 64 emoji easy to tell apart and to name (the name is read out and shown on hover). Each carries 6 bits of the check.
 */
export const SAS_EMOJI: readonly (readonly [string, string])[] = [
  ['🐶', '犬'], ['🐱', '猫'], ['🦁', 'ライオン'], ['🐴', '馬'], ['🦄', 'ユニコーン'], ['🐷', '豚'], ['🐘', '象'], ['🐰', 'うさぎ'],
  ['🐼', 'パンダ'], ['🐓', 'にわとり'], ['🐧', 'ペンギン'], ['🐢', 'かめ'], ['🐟', '魚'], ['🐙', 'たこ'], ['🦋', 'ちょう'], ['🌷', 'チューリップ'],
  ['🌳', '木'], ['🌵', 'サボテン'], ['🍄', 'きのこ'], ['🌏', '地球'], ['🌙', '月'], ['☁️', '雲'], ['🔥', '火'], ['🍌', 'バナナ'],
  ['🍎', 'りんご'], ['🍓', 'いちご'], ['🌽', 'とうもろこし'], ['🍕', 'ピザ'], ['🎂', 'ケーキ'], ['❤️', 'ハート'], ['😀', '笑顔'], ['🤖', 'ロボット'],
  ['🎩', 'シルクハット'], ['👓', 'めがね'], ['🔧', 'スパナ'], ['🎅', 'サンタ'], ['👍', 'いいね'], ['☂️', '傘'], ['⌛', '砂時計'], ['⏰', '目覚まし時計'],
  ['🎁', 'プレゼント'], ['💡', '電球'], ['📕', '本'], ['✏️', '鉛筆'], ['📎', 'クリップ'], ['✂️', 'はさみ'], ['🔒', '錠'], ['🔑', '鍵'],
  ['🔨', '金づち'], ['☎️', '電話'], ['🏁', 'チェッカーフラグ'], ['🚂', '機関車'], ['🚲', '自転車'], ['✈️', '飛行機'], ['🚀', 'ロケット'], ['🏆', 'トロフィー'],
  ['⚽', 'サッカーボール'], ['🎸', 'ギター'], ['🎺', 'トランペット'], ['🔔', 'ベル'], ['⚓', 'いかり'], ['🎧', 'ヘッドホン'], ['📁', 'フォルダー'], ['📌', '画びょう'],
];

export type PairSecret = Readonly<{ key: CryptoKey; room: string; sas: readonly number[] }>;

/** The pair's key, room and check from this side's ECDH key and the other public key. Null when that key is not a P-256 point. */
export async function derivePair(mine: Ecdh, theirPub: string): Promise<PairSecret | null> {
  const raw = unb64u(theirPub);
  if (!raw || raw.length !== 65) return null;
  let bits: ArrayBuffer;
  try {
    const pub = await subtle().importKey('raw', raw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    bits = await subtle().deriveBits({ name: 'ECDH', public: pub }, mine.priv, 256);
  } catch { return null; }
  const salt = await subtle().digest('SHA-256', enc.encode([mine.pub, theirPub].sort().join('.')));
  const hk = await subtle().importKey('raw', bits, 'HKDF', false, ['deriveBits']);
  const part = (info: string, n: number): Promise<ArrayBuffer> => subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode(info) }, hk, n);
  const key = await subtle().importKey('raw', await part('lgd-share key', 256), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  const room = hex(await part('lgd-share room', 256));
  const s = new Uint8Array(await part('lgd-share sas', 32));
  const v = ((s[0] ?? 0) << 16) | ((s[1] ?? 0) << 8) | (s[2] ?? 0);
  return { key, room, sas: [(v >> 18) & 63, (v >> 12) & 63, (v >> 6) & 63, v & 63] };
}

/** Encrypts a value (JSON) for the other device: base64url of IV + ciphertext. */
export async function seal(key: CryptoKey, value: unknown): Promise<string> {
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(value))));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return b64u(out);
}

/** Decrypts what `seal` made; null when it was not made with this key or was changed. */
export async function unseal(key: CryptoKey, c: string): Promise<unknown> {
  const b = unb64u(c);
  if (!b || b.length < 13) return null;
  try {
    const pt = await subtle().decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, key, b.subarray(12));
    return JSON.parse(dec.decode(pt)) as unknown;
  } catch { return null; }
}
