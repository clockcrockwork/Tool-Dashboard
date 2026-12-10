/**
 * 大きな記録（IndexedDB、`src/app/store/records.ts`）を持つ種類と、そのキーの末尾（`<配置ID>:table` の `table`）。
 * 書き出しはここにある記録だけを入れ、読み込みはここで確かめてから書く（P3d）。`clean` は読めない値に undefined を返す
 * （そのファイルは読み込まない）。読める値は、今の版の形（知らない項目を落とした値）にして返す。
 */
import type { RecordKind } from '../app/store/records';
import { readTable, tableRecord } from './table/table';
import { readScripts, scriptsRecord } from './script/script';
import { readShare, shareRecord } from './share/share';
import { readChat, chatRecord } from './chat/chat';
import { readSketch, sketchRecord } from './sketch/sketch';

export const WIDGET_RECORDS: Readonly<Record<string, RecordKind>> = {
  table: { kind: 'table', clean: (raw) => { const r = readTable(raw); return r.state === 'ok' ? tableRecord(r.value) : undefined; } },
  scripts: { kind: 'script', clean: (raw) => { const r = readScripts(raw); return r.state === 'ok' ? scriptsRecord(r.value) : undefined; } },
  items: { kind: 'share', clean: (raw) => { const r = readShare(raw); return r.state === 'ok' ? shareRecord(r.value) : undefined; } },
  // 「会話を保存」 turned off stays off when the state before a reading is put back (review 2026-12-10 #36).
  chat: { kind: 'chat', keepOff: 'keep', clean: (raw) => { const r = readChat(raw); return r.state === 'ok' ? chatRecord(r.value) : undefined; } },
  strokes: { kind: 'sketch', clean: (raw) => { const r = readSketch(raw); return r.state === 'ok' ? sketchRecord(r.strokes) : undefined; } },
};
