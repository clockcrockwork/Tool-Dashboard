/**
 * 翻訳の純粋な計算（プロトタイプ `langs`・`trSwap`・`trPaste`、Main.dc.html `renderVals()`）.
 */

export const LANGS: readonly string[] = ['日本語', '英語', '中国語', '韓国語', 'スペイン語', 'フランス語', 'ドイツ語'];
/** 翻訳元は「自動」を含む（仕様書 8章）. */
export const LANGS_FROM: readonly string[] = ['自動', ...LANGS];
export const TONES: readonly string[] = ['自然', '丁寧', '簡潔'];

/** プロトタイプの入力欄の初期値（`trIn`）. 入力は保存しないので、開くたびにこの文から始まる. */
export const TR_SAMPLE_IN = '明日の会議は15時からに変更になりました。資料は午前中に共有します。';
/** 貼り付けで入れる長さ（プロトタイプ `x.slice(0, 4000)`）. 翻訳に渡す長さも同じ. */
export const TR_IN_MAX = 4000;

export type TrPair = Readonly<{ from: string; to: string }>;
export type TrSwap = Readonly<{ from: string; to: string; input: string; out: string }>;

/**
 * 入れ替え: 言語の組と、入力と訳文の中身を同時に入れ替える（仕様書 8章）。翻訳元が「自動」なら日本語として扱う。
 * 訳文が無ければ入力はそのまま、訳文は空.
 */
export function swap(p: TrPair, input: string, out: string): TrSwap {
  const from = p.from === '自動' ? '日本語' : p.from;
  return { from: p.to, to: from, input: out || input, out: out ? input : '' };
}

/** The text a translation request takes (trimmed, at most `TR_IN_MAX`). Empty: nothing to translate. */
export const trSource = (input: string): string => input.trim().slice(0, TR_IN_MAX);
