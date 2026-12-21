/* 무한상상실 예약 — 학생 화면 */
(function () {
  'use strict';
  const IR = window.IR;
  const store = window.IRStore;
  const { PERIODS, AFTER, DOW, ACTIVE, STATUS_LABEL, esc, ymd, addDays, mondayOf, periodLabel, slotId, fmtDate, fmtShort } = IR;
  const MINE_KEY = 'imagination-room-mine-v1';
  const GUIDE_KEY = 'imagination-room-guide-skip';
  const $ = id => document.getElementById(id);

  const state = {
    settings: null,
    settingsSaved: false,
    slots: {},
    weekStart: null,
    day: 1,
    unsubSlots: null,
    guideShown: false,
    target: null, // { date, period } 또는 { id }
    mineSlots: {},
    busy: false
  };

  /* ── 시작 ── */
  function init() {
    const now = new Date();
    state.weekStart = homeWeek();
    state.day = now.getDay() >= 1 && now.getDay() <= 5 ? now.getDay() : 1;
    $('demoBanner').hidden = store.mode !== 'demo';

    $('prevWeek').addEventListener('click', () => moveWeek(-7));
    $('nextWeek').addEventListener('click', () => moveWeek(7));
    $('thisWeek').addEventListener('click', () => {
      const n = new Date();
      state.weekStart = homeWeek();
      state.day = n.getDay() >= 1 && n.getDay() <= 5 ? n.getDay() : 1;
      watchWeek();
      $('nextWeek').focus(); // 누른 버튼이 사라지므로 포커스를 옆 버튼으로
    });
    $('dayTabs').addEventListener('click', e => {
      const b = e.target.closest('[data-dow]');
      if (!b) return;
      state.day = Number(b.dataset.dow);
      renderDayTabs();
      $('grid').dataset.day = state.day;
    });
    $('dayTabs').addEventListener('keydown', onTabKey);
    $('gridBody').addEventListener('click', onCellClick);
    $('mineList').addEventListener('click', onMineClick);

    document.querySelectorAll('dialog [data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
    $('groupTypeField').addEventListener('change', updateGroupFields);
    $('bookForm').addEventListener('submit', onBookSubmit);
    $('openGuide').addEventListener('click', () => openGuide(false));
    $('rulesOpen').addEventListener('click', () => openGuide(true));
    $('guideOk').addEventListener('click', closeGuide);
    $('cancelForm').addEventListener('submit', onCancelSubmit);
    ['fId', 'fPin', 'fCancelPin'].forEach(id => $(id).addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, ''); }));

    store.watchSettings((s, meta) => {
      state.settings = s;
      state.settingsSaved = !!(meta && meta.saved);
      showNotice();
      render();
      autoGuide();
    }, showLoadError);
    // 설정을 늦게 받아도 첫 안내는 띄운다(기본 에티켓으로)
    setTimeout(autoGuide, 2500);

    watchWeek();
    renderMine();
    // 교시가 지나면 칸 상태가 바뀌므로 1분마다 다시 그린다
    setInterval(render, 60000);
  }

  // 처음 보여 줄 주: 평일이면 이번 주, 주말이면 다음 주
  function homeWeek() {
    const n = new Date();
    return mondayOf(n.getDay() === 0 || n.getDay() === 6 ? addDays(n, 2) : n);
  }

  function moveWeek(days) {
    state.weekStart = addDays(state.weekStart, days);
    watchWeek();
  }

  function watchWeek() {
    if (state.unsubSlots) state.unsubSlots();
    state.slots = {};
    const from = ymd(state.weekStart);
    const to = ymd(addDays(state.weekStart, 4));
    render();
    state.unsubSlots = store.watchSlots(from, to, slots => {
      state.slots = slots;
      $('loadError').hidden = true;
      render();
    }, showLoadError);
  }

  function showLoadError(err) {
    const box = $('loadError');
    box.hidden = false;
    box.textContent = errorText(err, 'load');
  }

  function showNotice() {
    const s = state.settings;
    const box = $('notice');
    if (!s && store.mode === 'firebase') {
      box.hidden = false;
      box.textContent = '선생님이 아직 예약 시간을 정하지 않았습니다. 잠시 뒤 다시 확인해 주세요.';
      return;
    }
    box.hidden = !(s && s.notice.trim());
    box.textContent = s ? s.notice.trim() : '';
  }

  /* ── 표 그리기 ── */
  function weekDates() { return [0, 1, 2, 3, 4].map(i => ymd(addDays(state.weekStart, i))); }

  function weekText(dates) {
    const a = IR.parseYmd(dates[0]);
    const b = IR.parseYmd(dates[4]);
    const left = (a.getMonth() + 1) + '월 ' + a.getDate() + '일';
    const right = (a.getMonth() === b.getMonth() ? '' : (b.getMonth() + 1) + '월 ') + b.getDate() + '일';
    return left + ' – ' + right;
  }

  function weekOffsetText() {
    const diff = Math.round((state.weekStart - mondayOf(new Date())) / (7 * 864e5));
    if (diff === 0) return '이번 주';
    if (diff === 1) return '다음 주';
    if (diff === -1) return '지난주';
    return diff > 0 ? diff + '주 뒤' : (-diff) + '주 전';
  }

  function render() {
    const dates = weekDates();
    const today = ymd(new Date());
    $('weekLabel').textContent = weekText(dates);
    $('weekSub').textContent = weekOffsetText();
    $('thisWeek').hidden = ymd(state.weekStart) === ymd(homeWeek());
    $('grid').dataset.day = state.day;

    $('gridHead').innerHTML = '<th scope="col" class="corner"><span class="sr-only">교시</span></th>' + dates.map((d, i) =>
      '<th scope="col" data-dow="' + (i + 1) + '"' + (d === today ? ' class="today" aria-current="date"' : '') + '>' +
      '<span class="dow">' + DOW[i + 1] + '</span><span class="date">' + fmtShort(d) + (d === today ? '<span class="sr-only"> 오늘</span>' : '') + '</span></th>').join('');

    const times = state.settings ? state.settings.times : IR.DEFAULT_SETTINGS.times;
    const now = new Date();
    $('gridBody').innerHTML = PERIODS.map(p => {
      const head = '<th scope="row"><span class="period">' + periodLabel(p) + '</span>' +
        '<span class="time">' + esc(times[p - 1]) + '</span></th>';
      const cells = dates.map((d, i) => '<td data-dow="' + (i + 1) + '"' + (d === today ? ' class="today"' : '') + '>' + cellHtml(d, p, now) + '</td>').join('');
      const divider = p === AFTER ? '<tr class="divider"><th colspan="6" scope="colgroup"><span>방과후 · 선생님 승인 후 확정</span></th></tr>' : '';
      return divider + '<tr' + (p === AFTER ? ' class="after"' : '') + '>' + head + cells + '</tr>';
    }).join('');

    renderDayTabs();
  }

  function cellHtml(date, p, now) {
    const id = slotId(date, p);
    const slot = state.slots[id];
    const st = IR.cellState(state.settings, slot, date, p, now);
    const where = fmtDate(date) + ' ' + periodLabel(p);
    const data = ' data-date="' + date + '" data-period="' + p + '"';
    switch (st.kind) {
      case 'open':
        return '<button type="button" class="cell open"' + data + ' aria-label="' + where + ' ' + (p === AFTER ? '승인 요청하기' : '예약하기') + '">' +
          '<span class="cell-main"><span class="plus" aria-hidden="true">+</span>' + (p === AFTER ? '승인 요청' : '예약') + '</span></button>';
      case 'taken':
      case 'pending': {
        const label = st.kind === 'pending' ? '승인 대기' : (slot.status === 'approved' ? '승인됨' : '예약됨');
        return '<button type="button" class="cell ' + st.kind + '"' + data + ' aria-label="' + where + ' ' + label + ', ' + esc(slot.group) + '">' +
          '<span class="cell-tag">' + label + '</span>' +
          '<span class="cell-main">' + esc(slot.group) + '</span>' +
          '<span class="cell-sub">' + esc(slot.name) + '</span></button>';
      }
      case 'blocked':
        return '<div class="cell closed blocked"><span class="cell-tag">예약 불가</span>' + (st.reason ? '<span class="cell-sub">' + esc(st.reason) + '</span>' : '') + '</div>';
      case 'closed':
        return '<div class="cell closed"><span class="cell-tag">예약 불가</span></div>';
      case 'past':
        return '<div class="cell past"><span class="cell-tag">지남</span></div>';
      case 'later':
        return '<div class="cell closed later"><span class="cell-tag">' + fmtShort(st.opens) + ' 열림</span></div>';
      default:
        return '<div class="cell past"><span class="sr-only">준비 중</span></div>';
    }
  }

  function renderDayTabs() {
    const dates = weekDates();
    const today = ymd(new Date());
    $('dayTabs').innerHTML = dates.map((d, i) => {
      const dow = i + 1;
      const sel = dow === state.day;
      return '<button type="button" role="tab" data-dow="' + dow + '" aria-selected="' + sel + '" tabindex="' + (sel ? 0 : -1) + '"' +
        (d === today ? ' class="today"' : '') + '>' + DOW[dow] + '<span>' + fmtShort(d) + '</span></button>';
    }).join('');
  }

  function onTabKey(e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    state.day = ((state.day - 1 + (e.key === 'ArrowRight' ? 1 : 4)) % 5) + 1;
    renderDayTabs();
    $('grid').dataset.day = state.day;
    $('dayTabs').querySelector('[aria-selected="true"]').focus();
  }

  /* ── 칸 누르기 ── */
  function onCellClick(e) {
    const b = e.target.closest('button.cell');
    if (!b) return;
    const date = b.dataset.date;
    const period = Number(b.dataset.period);
    if (b.classList.contains('open')) openBook(date, period);
    else openView(slotId(date, period));
  }

  function openBook(date, period) {
    state.target = { date, period };
    const s = state.settings;
    const times = s ? s.times : IR.DEFAULT_SETTINGS.times;
    $('bookForm').hidden = false;
    $('bookDone').hidden = true;
    $('bookTitle').textContent = period === AFTER ? '방과후 사용 요청' : '예약하기';
    $('bookSubmit').textContent = period === AFTER ? '승인 요청 보내기' : '예약하기';
    $('bookSlot').textContent = fmtDate(date) + ' · ' + periodLabel(period) + ' · ' + times[period - 1];
    $('afterNote').hidden = period !== AFTER;
    $('rulesTitle').textContent = '이용 에티켓 ' + ruleLines().length + '가지';
    // 공용 기기에서 앞 학생의 이름·학번이 남지 않게 매번 비운다
    $('bookForm').reset();
    updateGroupFields();
    clearErrors();
    const dialog = $('bookDialog');
    dialog.showModal();
    dialog.scrollTop = 0;
    $('fGroupClass').focus({ preventScroll: true });
  }

  function updateGroupFields() {
    const type = $('bookForm').elements.groupType.value;
    $('classField').hidden = $('fClass').disabled = type !== 'class';
    $('clubField').hidden = $('fClub').disabled = type !== 'club';
    clearErrors($('groupFields'));
    $('bookError').textContent = '';
  }

  function clearErrors(scope = $('bookForm')) {
    scope.querySelectorAll('.field-error, #bookError').forEach(el => { el.textContent = ''; });
    scope.querySelectorAll('[aria-invalid]').forEach(el => el.removeAttribute('aria-invalid'));
  }

  function fieldError(inputId, errId, msg) {
    $(errId).textContent = msg;
    if (inputId) $(inputId).setAttribute('aria-invalid', 'true');
  }

  function readForm() {
    clearErrors();
    const groupType = $('bookForm').elements.groupType.value;
    const groupField = groupType === 'class' ? $('fClass') : $('fClub');
    const v = {
      group: groupType ? groupField.value.trim() : '',
      name: $('fName').value.trim(),
      studentId: $('fId').value.trim(),
      people: Number($('fPeople').value),
      pin: $('fPin').value.trim(),
      purpose: $('fPurpose').value.trim()
    };
    let first = null;
    const bad = (input, err, msg) => { fieldError(input, err, msg); if (!first) first = input || 'fAgree'; };
    if (!groupType) bad('fGroupClass', 'eGroupType', '반 또는 동아리를 골라 주세요.');
    else if (!v.group && groupType === 'class') bad('fClass', 'eClass', '학급을 골라 주세요.');
    else if (!v.group) bad('fClub', 'eClub', '동아리 이름을 적어 주세요.');
    if (!/^[가-힣a-zA-Z ]{2,10}$/.test(v.name)) bad('fName', 'eName', '이름을 2~10글자로 적어 주세요.');
    if (!/^\d{4,6}$/.test(v.studentId)) bad('fId', 'eId', '학번은 숫자 4~6자리입니다.');
    if (!Number.isInteger(v.people) || v.people < 1 || v.people > 40) bad('fPeople', 'ePeople', '1~40명 사이로 적어 주세요.');
    if (!/^\d{4}$/.test(v.pin)) bad('fPin', 'ePin', '숫자 4자리를 정해 주세요.');
    if (!$('fAgree').checked) bad(null, 'eAgree', '이용 에티켓을 읽고 체크해 주세요.');
    if (first) { $(first).focus(); return null; }
    return v;
  }

  async function onBookSubmit(e) {
    e.preventDefault();
    if (state.busy || !state.target) return;
    const v = readForm();
    if (!v) return;
    const { date, period } = state.target;
    const s = state.settings;

    if (s && s.weeklyLimit > 0 && IR.groupCountInWeek(state.slots, v.group, date) >= s.weeklyLimit) {
      $('bookError').textContent = '‘' + v.group + '’은(는) 이번 주에 이미 ' + s.weeklyLimit + '번 예약했습니다. 한 모둠은 일주일에 ' + s.weeklyLimit + '번까지 예약할 수 있습니다.';
      return;
    }

    setBusy(true, $('bookSubmit'), '보내는 중…');
    try {
      const res = await store.book(Object.assign({ date, period }, v));
      addMine({ id: res.id, date, period, group: v.group });
      $('bookForm').hidden = true;
      $('bookDone').hidden = false;
      $('doneTitle').textContent = res.status === 'pending' ? '승인 요청을 보냈습니다' : '예약했습니다';
      $('doneSlot').textContent = fmtDate(date) + ' · ' + periodLabel(period) + ' · ' + v.group;
      $('doneText').textContent = (res.status === 'pending' ? '선생님이 승인하면 확정됩니다. ' : '') +
        '취소할 때 방금 정한 비밀번호 4자리가 필요하니 기억해 두세요.';
      $('bookDone').querySelector('[data-close]').focus();
      renderMine();
    } catch (err) {
      $('bookError').textContent = errorText(err, 'book');
    } finally {
      setBusy(false, $('bookSubmit'), period === AFTER ? '승인 요청 보내기' : '예약하기');
    }
  }

  function openView(id) {
    const slot = state.slots[id] || (state.mineSlots && state.mineSlots[id]);
    if (!slot) return;
    state.target = { id };
    const times = state.settings ? state.settings.times : IR.DEFAULT_SETTINGS.times;
    $('viewSlot').textContent = fmtDate(slot.date) + ' · ' + periodLabel(slot.period) + ' · ' + times[slot.period - 1];
    const rows = [
      ['상태', (slot.status === 'pending' ? '⏳ ' : '') + (STATUS_LABEL[slot.status] || slot.status)],
      ['동아리·모둠', slot.group],
      ['대표 학생', slot.name],
      ['인원', slot.people + '명']
    ];
    if (slot.purpose) rows.push(['목적', slot.purpose]);
    if (slot.note) rows.push(['선생님 메모', slot.note]);
    $('viewInfo').innerHTML = rows.map(r => '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>').join('');
    const canCancel = ACTIVE.includes(slot.status) && !isPast(slot);
    $('cancelForm').hidden = !canCancel;
    $('fCancelPin').value = '';
    $('cancelError').textContent = '';
    $('viewDialog').showModal();
    if (canCancel) $('fCancelPin').focus();
  }

  function isPast(slot) {
    const today = ymd(new Date());
    if (slot.date < today) return true;
    if (slot.date > today) return false;
    const times = state.settings ? state.settings.times : IR.DEFAULT_SETTINGS.times;
    const start = IR.startMinutes(times[slot.period - 1]);
    const n = new Date();
    return start != null && n.getHours() * 60 + n.getMinutes() >= start;
  }

  async function onCancelSubmit(e) {
    e.preventDefault();
    if (state.busy || !state.target || !state.target.id) return;
    const pin = $('fCancelPin').value.trim();
    if (!/^\d{4}$/.test(pin)) {
      $('cancelError').textContent = '비밀번호 숫자 4자리를 넣어 주세요.';
      $('fCancelPin').focus();
      return;
    }
    setBusy(true, $('cancelSubmit'), '취소하는 중…');
    try {
      await store.cancel(state.target.id, pin);
      $('viewDialog').close();
      toast('예약을 취소했습니다.');
      renderMine();
    } catch (err) {
      $('cancelError').textContent = errorText(err, 'cancel');
      $('fCancelPin').select();
    } finally {
      setBusy(false, $('cancelSubmit'), '예약 취소');
    }
  }

  /* ── 이용 에티켓 팝업 ── */
  function ruleLines() {
    const text = state.settings ? state.settings.rules : IR.DEFAULT_SETTINGS.rules;
    return text.split('\n').map(t => t.trim()).filter(Boolean);
  }

  function openGuide(fromBooking) {
    $('guideList').innerHTML = ruleLines().map(t => '<li>' + esc(t) + '</li>').join('');
    // 예약 창에서 다시 볼 때는 '오늘 하루 보지 않기'가 필요 없다
    $('guideSkipWrap').hidden = !!fromBooking;
    $('guideSkip').checked = false;
    $('guideDialog').showModal();
    $('guideOk').focus();
  }

  function closeGuide() {
    if ($('guideSkip').checked) {
      try { localStorage.setItem(GUIDE_KEY, ymd(new Date())); } catch (e) { /* 저장 못 하면 다음에 또 보임 */ }
    }
    $('guideDialog').close();
  }

  // 처음 들어올 때 한 번: 오늘 하루 보지 않기를 고르지 않았고, 다른 창이 열려 있지 않을 때
  function autoGuide() {
    if (state.guideShown) return;
    if (store.mode === 'firebase' && !state.settings && !state.guideWaited) { state.guideWaited = true; return; }
    state.guideShown = true;
    let skipped = null;
    try { skipped = localStorage.getItem(GUIDE_KEY); } catch (e) { /* 무시 */ }
    if (skipped === ymd(new Date())) return;
    if (document.querySelector('dialog[open]')) return;
    openGuide(false);
  }

  /* ── 이 기기에서 한 예약 ── */
  function loadMine() {
    try { return JSON.parse(localStorage.getItem(MINE_KEY) || '[]').filter(m => m && m.id && m.date); }
    catch (e) { return []; }
  }
  function addMine(item) {
    const list = loadMine().filter(m => m.id !== item.id);
    list.push(item);
    try { localStorage.setItem(MINE_KEY, JSON.stringify(list.slice(-20))); } catch (e) { /* 저장 못 해도 예약 자체는 됨 */ }
  }

  async function renderMine() {
    const today = ymd(new Date());
    const list = loadMine().filter(m => m.date >= today).sort((a, b) => (a.date + a.period).localeCompare(b.date + b.period));
    const box = $('mineList');
    if (!list.length) {
      box.innerHTML = '<li class="empty">아직 없습니다.</li>';
      return;
    }
    let slots = {};
    try { slots = await store.getSlots(list.map(m => m.id)); } catch (e) { /* 상태를 못 읽으면 기본 정보만 */ }
    state.mineSlots = slots;
    box.innerHTML = list.map(m => {
      const s = slots[m.id];
      const status = s ? s.status : null;
      const label = status ? (STATUS_LABEL[status] || status) : '상태 확인 안 됨';
      const note = s && s.note ? ' · ' + esc(s.note) : '';
      const active = s && ACTIVE.includes(status);
      return '<li class="mine-item status-' + esc(status || 'unknown') + '">' +
        '<div><strong>' + fmtDate(m.date) + ' ' + periodLabel(m.period) + '</strong>' +
        '<span class="mine-meta">' + esc(m.group) + ' · <span class="status-text">' + (status === 'pending' ? '⏳ ' : '') + esc(label) + '</span>' + note + '</span></div>' +
        (active ? '<button type="button" class="btn ghost small" data-id="' + esc(m.id) + '">보기·취소</button>' : '') + '</li>';
    }).join('');
  }

  function onMineClick(e) {
    const b = e.target.closest('[data-id]');
    if (b) openView(b.dataset.id);
  }

  /* ── 공통 ── */
  function setBusy(on, btn, text) {
    state.busy = on;
    btn.disabled = on;
    btn.textContent = text;
  }

  function errorText(err, ctx) {
    const c = err && err.code;
    if (c === 'taken') return '방금 다른 모둠이 먼저 예약했습니다. 다른 칸을 골라 주세요.';
    if (c === 'closed') return '이 시간은 지금 예약할 수 없습니다. 선생님이 막았거나 예약 기간이 아닙니다.';
    if (c === 'pin') return '비밀번호가 맞지 않습니다. 예약할 때 정한 숫자 4자리를 넣어 주세요.';
    if (c === 'gone') return '이미 취소되었거나 없는 예약입니다.';
    if (c === 'timeout' || c === 'network') return ctx === 'load'
      ? '예약 현황을 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.'
      : '서버 응답이 없습니다. 인터넷 연결을 확인한 뒤 새로고침해서 예약이 들어갔는지 확인해 주세요.';
    if (c === 'auth') return '로그인 설정에 문제가 있습니다. 선생님께 알려 주세요. (익명 로그인 꺼짐)';
    if (c === 'storage') return '이 브라우저에 저장할 수 없습니다. 개인정보 보호 모드인지 확인해 주세요.';
    if (c === 'denied') return '권한이 없어 처리하지 못했습니다. 선생님께 알려 주세요.';
    return '처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' + (err && err.message ? ' (' + err.message + ')' : '');
  }

  let toastTimer = null;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3000);
  }

  init();
})();
