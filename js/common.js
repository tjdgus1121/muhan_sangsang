/* 무한상상실 예약 — 학생·관리 화면이 함께 쓰는 날짜·교시·상태 계산 */
(function () {
  'use strict';

  const AFTER = 8; // 8번째 칸 = 방과후
  const PERIODS = [1, 2, 3, 4, 5, 6, 7, 8];
  const DOW = ['일', '월', '화', '수', '목', '금', '토'];
  const ACTIVE = ['booked', 'pending', 'approved'];
  const STATUS_LABEL = {
    booked: '예약됨',
    pending: '승인 대기',
    approved: '승인됨',
    rejected: '반려',
    cancelled: '취소됨'
  };

  const DEFAULT_SETTINGS = {
    weekly: {
      1: [true, true, true, true, true, true, true, true],
      2: [true, true, true, true, true, true, true, true],
      3: [true, true, true, true, true, true, true, true],
      4: [true, true, true, true, true, true, true, true],
      5: [true, true, true, true, true, true, true, true]
    },
    blocked: {},
    notice: '',
    rules: [
      '예약한 시간에만 쓰고, 끝나면 다음 모둠을 위해 제때 나옵니다.',
      '사용한 책상·도구는 제자리에 두고, 쓰레기는 직접 치웁니다.',
      '3D 프린터 같은 장비는 선생님께 사용법을 들은 뒤 씁니다.',
      '장비가 고장 나거나 이상하면 바로 선생님께 알립니다.',
      '못 오게 되면 미리 예약을 취소해 다른 모둠이 쓸 수 있게 합니다.'
    ].join('\n'),
    daysAhead: 14,
    weeklyLimit: 2,
    times: ['08:50–09:40', '09:50–10:40', '10:50–11:40', '11:50–12:40', '13:40–14:30', '14:40–15:30', '15:40–16:30', '16:40–']
  };

  function pad(n) { return String(n).padStart(2, '0'); }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseYmd(s) {
    const [y, m, d] = String(s).split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function addDays(d, n) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; }
  function mondayOf(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
  function periodLabel(p) { return p === AFTER ? '방과후' : p + '교시'; }
  function slotId(date, p) { return date + '_' + p; }
  function fmtDate(s) { const d = parseYmd(s); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일(' + DOW[d.getDay()] + ')'; }
  function fmtShort(s) { const d = parseYmd(s); return (d.getMonth() + 1) + '/' + d.getDate(); }

  // 공개 화면에는 가운데 글자를 가린 이름만 보인다(홍길동 → 홍*동)
  function maskName(n) {
    n = String(n || '').trim();
    if (n.length <= 1) return n;
    if (n.length === 2) return n[0] + '*';
    return n[0] + '*'.repeat(n.length - 2) + n[n.length - 1];
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function normGroup(g) { return String(g || '').replace(/\s+/g, '').toLowerCase(); }
  function startMinutes(label) {
    const m = /(\d{1,2}):(\d{2})/.exec(label || '');
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }

  // 저장된 설정에 빠진 값이 있어도 화면이 깨지지 않게 기본값으로 채운다
  function normalizeSettings(s) {
    const src = s || {};
    const out = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    if (src.weekly) {
      for (let d = 1; d <= 5; d++) {
        const row = src.weekly[d] || src.weekly[String(d)];
        if (Array.isArray(row)) out.weekly[d] = PERIODS.map((_, i) => row[i] === true);
      }
    }
    if (src.blocked && typeof src.blocked === 'object') out.blocked = src.blocked;
    if (typeof src.notice === 'string') out.notice = src.notice;
    if (typeof src.rules === 'string') out.rules = src.rules;
    if (Number.isInteger(src.daysAhead)) out.daysAhead = src.daysAhead;
    if (Number.isInteger(src.weeklyLimit)) out.weeklyLimit = src.weeklyLimit;
    if (Array.isArray(src.times)) out.times = PERIODS.map((_, i) => String(src.times[i] == null ? out.times[i] : src.times[i]));
    return out;
  }

  // 한 칸의 상태: open(예약 가능) taken pending past blocked closed later none
  function cellState(settings, slot, date, p, now) {
    if (slot && ACTIVE.includes(slot.status)) {
      return { kind: slot.status === 'pending' ? 'pending' : 'taken' };
    }
    if (!settings) return { kind: 'none' };
    const today = ymd(now);
    if (date < today) return { kind: 'past' };
    if (date === today) {
      const start = startMinutes(settings.times[p - 1]);
      if (start != null && now.getHours() * 60 + now.getMinutes() >= start) return { kind: 'past' };
    }
    const block = settings.blocked[date];
    if (block && Array.isArray(block.periods) && block.periods.includes(p)) {
      return { kind: 'blocked', reason: block.reason || '' };
    }
    const dow = parseYmd(date).getDay();
    if (dow < 1 || dow > 5 || !settings.weekly[dow][p - 1]) return { kind: 'closed' };
    const last = ymd(addDays(now, settings.daysAhead));
    if (date > last) return { kind: 'later', opens: ymd(addDays(parseYmd(date), -settings.daysAhead)) };
    return { kind: 'open' };
  }

  // 같은 주(월~금)에 같은 모둠이 잡아 둔 예약 수 — 학생 화면에서만 확인하는 한도
  function groupCountInWeek(slots, group, date) {
    const mon = ymd(mondayOf(parseYmd(date)));
    const fri = ymd(addDays(mondayOf(parseYmd(date)), 4));
    const key = normGroup(group);
    return Object.values(slots).filter(s => s.date >= mon && s.date <= fri && ACTIVE.includes(s.status) && normGroup(s.group) === key).length;
  }

  function codedError(code, message) { const e = new Error(message || code); e.code = code; return e; }

  window.IR = {
    AFTER, PERIODS, DOW, ACTIVE, STATUS_LABEL, DEFAULT_SETTINGS,
    pad, ymd, parseYmd, addDays, mondayOf, periodLabel, slotId, fmtDate, fmtShort,
    maskName, esc, normGroup, startMinutes, normalizeSettings, cellState, groupCountInWeek, codedError
  };
})();
