/**
 * 翻訳の記録（区画 `w:translate` の data）: 言語の組だけ（実装ガイド 6章 `trFrom`・`trTo`）。入力した文章と訳文は保存しない
 * （`status.ts` の一時状態と実行状態。実装ガイド 6章の保存する項目に無い）. 文体は設定（`cfg.tone`）.
 */
import type { WidgetDataDef } from '../../app/store/store';
import { isObj } from '../shared/guards';
import { LANGS, LANGS_FROM } from './translate';

export type TranslateData = { from: string; to: string };

export const translateData: WidgetDataDef<TranslateData> = {
  version: 1,
  initial: () => ({ from: '自動', to: '英語' }),
  sanitize: (raw) => {
    if (!isObj(raw)) return null;
    return {
      from: LANGS_FROM.includes(raw.from as string) ? raw.from as string : '自動',
      to: LANGS.includes(raw.to as string) ? raw.to as string : '英語',
    };
  },
};
