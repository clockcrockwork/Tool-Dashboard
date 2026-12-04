/**
 * パスワード生成の長さ・数字・記号と、生成した文字列（保存しない一時状態。配置ごと）. 生成した文字列は区画・書き出し・候補のどれにも
 * 入れない（実装ガイド 6章「パスワードは覚えない」）。再読み込みで長さ16・数字ありに戻り、新しく作り直す.
 * 作った文字列は指紋だけを覚え（`../shared/secrets.ts`）、クリップボード履歴が同じ文字を保存する前に確かめる.
 */
import type { Dashboard } from '../../app/store/store';
import { copyText } from '../../app/store/copy';
import { tempState } from '../shared/temp-state';
import { rememberSecret } from '../shared/secrets';
import { PW_COPIED, PW_INIT_OPTS, genPassword, pwLen, type PwOpts } from './pass';

/** Without a cryptographic random source nothing is made (the field stays empty and copy does nothing). */
function make(o: PwOpts): string {
  try { return genPassword(o); } catch { return ''; }
}

export type PwState = PwOpts & Readonly<{ pw: string }>;

const pass = tempState<PwState>(() => ({ ...PW_INIT_OPTS, pw: make(PW_INIT_OPTS) }));

/** The state of a placement; the first password is made once, when the widget is first shown. */
export const pwOf = (d: Dashboard, id: string): PwState => {
  const s = pass.ensure(d, id);
  rememberSecret(d, s.pw);
  return s;
};

/** Changing the length or the characters makes a new password (prototype `pwRegen`); {} only makes a new one. */
export function pwRegen(d: Dashboard, id: string, o: Partial<PwOpts> = {}): void {
  const cur = pass.ensure(d, id);
  const next = { len: pwLen(o.len ?? cur.len), num: o.num ?? cur.num, sym: o.sym ?? cur.sym };
  const pw = make(next);
  rememberSecret(d, pw);
  pass.set(d, id, { ...next, pw });
}

export async function pwCopy(d: Dashboard, id: string): Promise<boolean> {
  const pw = pwOf(d, id).pw;
  return pw ? copyText(d, pw, PW_COPIED) : false;
}
