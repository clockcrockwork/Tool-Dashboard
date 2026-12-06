import { describe, expect, it } from 'vitest';
import { weekDays, weekDots } from './week';
import { initialAgenda } from '../agenda/data';

describe('週間カレンダー (prototype week)', () => {
  it('今日を含む1週間。月曜はじまり・日曜はじまり', () => {
    const now = new Date(2026, 10, 19, 10, 24, 36);
    const mon = weekDays(now, false);
    expect(mon.map(x => x.dow + x.d)).toEqual(['月16', '火17', '水18', '木19', '金20', '土21', '日22']);
    expect(mon.map(x => x.cls)).toEqual(['', '', '', 'on', '', '', '']);
    expect(weekDays(now, true).map(x => x.d)).toEqual([15, 16, 17, 18, 19, 20, 21]);
  });
  it('点はその日の予定の件数: 0件は点なし、1〜3件は件数、4件以上は3つ', () => {
    expect([0, 1, 2, 3, 4, 9, -1].map(weekDots)).toEqual(['', '•', '••', '•••', '•••', '•••', '']);
    const at = (d: number, h = 9, mi = 0): { ts: number } => ({ ts: new Date(2026, 10, d, h, mi).getTime() });
    // 月16: 1件、火17: 0時と23:59の2件（その日のうち）、水18: 0件、木19: 4件、金20: 3件、土21: 0件、日22: 1件。前後の週は数えない
    const events = [at(16), at(17, 0), at(17, 23, 59), at(19), at(19, 10), at(19, 11), at(19, 12), at(20), at(20), at(20), at(22, 23, 59), at(15, 23, 59), at(23, 0)];
    expect(weekDays(new Date(2026, 10, 19), false, events).map(x => x.dots)).toEqual(['•', '••', '', '•••', '•••', '', '•']);
    // 日曜はじまりなら 15日（日）から
    expect(weekDays(new Date(2026, 10, 19), true, events).map(x => x.dots)).toEqual(['•', '•', '••', '', '•••', '•••', '']);
    expect(weekDays(new Date(2026, 10, 19), false).map(x => x.dots)).toEqual(['', '', '', '', '', '', '']);
  });
  it('既定の予定の記録（プロトタイプ events）では 木19・金20・日22 に1つずつ（プロトタイプの見本の点とは違う）', () => {
    const now = new Date(2026, 10, 19, 10, 24, 36);
    expect(weekDays(now, false, initialAgenda(now.getTime()).events).map(x => x.dots)).toEqual(['', '', '', '•', '•', '', '•']);
  });
  it('祝日は hol と読み上げの名前。月・年をまたぐ週', () => {
    const gw = weekDays(new Date(2026, 4, 6), false);
    expect(gw.filter(x => x.hol).map(x => String(x.d) + x.hn)).toEqual(['4、みどりの日', '5、こどもの日', '6、振替休日']);
    expect(gw.find(x => x.d === 6)?.cls).toBe('on hol');
    const ny = weekDays(new Date(2026, 11, 31), false);
    expect(ny.map(x => x.d)).toEqual([28, 29, 30, 31, 1, 2, 3]);
    expect(ny.find(x => x.d === 1)?.hn).toBe('、元日');
    // 去年の同じ日付は今日にしない
    expect(weekDays(new Date(2027, 0, 1), false).filter(x => x.cls.includes('on')).map(x => x.d)).toEqual([1]);
  });
});
