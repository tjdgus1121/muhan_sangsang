/* 무한상상실 예약 — 선생님 관리 화면 */
(function () {
  'use strict';
  const IR = window.IR;
  const store = window.IRStore;
  const { PERIODS, AFTER, DOW, ACTIVE, STATUS_LABEL, esc, ymd, addDays, mondayOf, periodLabel, fmtDate, normalizeSettings } = IR;
  const $ = id => document.getElementById(id);

  const state = {
    settings: normalizeSettings(null),
    saved: false,
    draftWeekly: null,
    rows: [],
    pending: [],
    unsubs: [],
    decide: null, // { id, status, slot }
    started: false
  };

  /* ── 로그인 ── */
  function init() {
    $('demoBanner').hidden = store.mode !== 'demo';
    $('signIn').addEventListener('click', async () => {
      $('signIn').disabled = true;
      try { await store.signIn(); }
      catch (e) { showError(errorText(e)); }
      finally { $('signIn').disabled = false; }
    });
    $('signOut').addEventListener('click', () => store.signOut());

    store.watchAdmin(info => {
      $('adminError').hidden = true;
      $('signOut').hidden = store.mode === 'demo' || info.state === 'signedOut';
      if (info.state === 'admin') {
        $('who').textContent = store.mode === 'demo' ? '체험 모드로 보는 중' : info.email + ' 로 로그인함';
        $('loginView').hidden = true;
        $('adminView').hidden = false;
        startAdmin();
        return;
      }
      stopAdmin();
      $('adminView').hidden = true;
      $('loginView').hidden = info.state === 'checking';
      if (info.state === 'checking') $('who').textContent = '관리자 계정인지 확인하는 중…';
      else if (info.state === 'notAdmin') {
        $('who').textContent = info.email + ' 로 로그인함';
        $('loginText').textContent = '이 계정은 관리자로 등록되어 있지 않습니다. 다른 계정으로 로그인하거나, Firebase 콘솔의 admins 컬렉션에 이 이메일을 추가하세요.';
      } else if (info.state === 'error') {
        showError(errorText(info.error));
        $('who').textContent = '선생님 계정으로 로그인하세요.';
      } else {
        $('who').textContent = '선생님 계정으로 로그인하세요.';
        $('loginText').textContent = '관리자로 등록된 Google 계정으로 로그인해야 합니다.';
      }
    });
  }

  function startAdmin() {
    if (state.started) return;
    state.started = true;
    if (!state.bound) bindAdmin();
    state.unsubs.push(store.watchSettings((s, meta) => {
      state.saved = !!(meta && meta.saved);
      state.settings = s || normalizeSettings(null);
      $('unsavedBanner').hidden = state.saved;
      if (!state.draftDirty) state.draftWeekly = JSON.parse(JSON.stringify(state.settings.weekly));
      renderHours();
      renderBlocks();
      fillSettingsForm();
    }, e => showError(errorText(e))));
    state.unsubs.push(store.watchPending(rows => {
      state.pending = rows.sort((a, b) => (a.date + a.period).localeCompare(b.date + b.period));
      renderPending();
    }, e => showError(errorText(e))));
    loadList();
  }

  function stopAdmin() {
    state.unsubs.forEach(u => u());
    state.unsubs = [];
    state.started = false;
  }

  function bindAdmin() {
    state.bound = true;
    const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
    tabs.forEach(t => t.addEventListener('click', () => selectTab(t)));
    document.querySelector('.tabs').addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      selectTab(next);
      next.focus();
    });

    const mon = mondayOf(new Date());
    $('rFrom').value = ymd(mon);
    $('rTo').value = ymd(addDays(mon, 11));
    $('rangeForm').addEventListener('submit', e => { e.preventDefault(); loadList(); });
    $('rAll').addEventListener('change', renderList);
    $('csvBtn').addEventListener('click', downloadCsv);
    $('listBody').addEventListener('click', onRowAction);
    $('pendingList').addEventListener('click', onRowAction);

    $('hoursTable').addEventListener('click', onHoursClick);
    $('allOn').addEventListener('click', () => setAllHours(true));
    $('allOff').addEventListener('click', () => setAllHours(false));
    $('saveHours').addEventListener('click', saveHours);

    $('bPeriods').innerHTML = PERIODS.map(p => '<label class="check"><input type="checkbox" value="' + p + '"> ' + periodLabel(p) + '</label>').join('');
    $('bAll').addEventListener('change', () => { $('bPeriods').querySelectorAll('input').forEach(i => { i.checked = $('bAll').checked; }); });
    $('bDate').value = ymd(new Date());
    $('blockForm').addEventListener('submit', addBlock);
    $('blockList').addEventListener('click', removeBlock);

    $('sTimes').innerHTML = PERIODS.map(p => '<div class="field"><label for="sTime' + p + '">' + periodLabel(p) + '</label><input id="sTime' + p + '" maxlength="13"></div>').join('');
    $('settingsForm').addEventListener('submit', saveSettingsForm);

    document.querySelectorAll('dialog [data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
    $('decideForm').addEventListener('submit', submitDecide);
  }

  function selectTab(tab) {
    document.querySelectorAll('[role="tab"]').forEach(t => {
      const on = t === tab;
      t.setAttribute('aria-selected', on);
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute('aria-controls')).hidden = !on;
    });
  }

  /* ── 승인 요청 ── */
  function renderPending() {
    $('pendingCount').textContent = state.pending.length;
    const box = $('pendingList');
    if (!state.pending.length) { box.innerHTML = '<li class="empty">들어온 요청이 없습니다.</li>'; return; }
    box.innerHTML = state.pending.map(r => {
      const b = r.booker || {};
      return '<li class="request">' +
        '<div class="request-main"><strong>' + fmtDate(r.date) + ' 방과후</strong>' +
        '<span>' + esc(r.group) + ' · ' + esc(b.name || r.name) + (b.studentId ? ' (' + esc(b.studentId) + ')' : '') + ' · ' + r.people + '명</span>' +
        (r.purpose ? '<span class="muted">' + esc(r.purpose) + '</span>' : '') + '</div>' +
        '<div class="request-actions">' +
        '<button type="button" class="btn ghost small" data-act="rejected" data-id="' + esc(r.id) + '">반려</button>' +
        '<button type="button" class="btn primary small" data-act="approved" data-id="' + esc(r.id) + '">승인</button></div></li>';
    }).join('');
  }

  /* ── 예약 현황 ── */
  async function loadList() {
    const from = $('rFrom').value;
    const to = $('rTo').value;
    if (!from || !to || from > to) { $('listSummary').textContent = '시작 날짜가 끝 날짜보다 앞서야 합니다.'; return; }
    $('listSummary').textContent = '불러오는 중…';
    try {
      state.rows = (await store.listBookings(from, to)).sort((a, b) => (a.date + a.period).localeCompare(b.date + b.period));
      renderList();
    } catch (e) {
      $('listSummary').textContent = errorText(e);
    }
  }

  function visibleRows() {
    return $('rAll').checked ? state.rows : state.rows.filter(r => ACTIVE.includes(r.status));
  }

  function renderList() {
    const rows = visibleRows();
    $('csvBtn').disabled = !rows.length;
    $('listSummary').textContent = $('rFrom').value + ' ~ ' + $('rTo').value + ' · ' + rows.length + '건';
    if (!rows.length) { $('listBody').innerHTML = '<tr><td colspan="9" class="empty">예약이 없습니다.</td></tr>'; return; }
    $('listBody').innerHTML = rows.map(r => {
      const b = r.booker || {};
      const active = ACTIVE.includes(r.status);
      return '<tr class="status-' + esc(r.status) + '">' +
        '<td>' + fmtDate(r.date) + '</td><td>' + periodLabel(r.period) + '</td>' +
        '<td><span class="status-pill ' + esc(r.status) + '">' + esc(STATUS_LABEL[r.status] || r.status) + '</span></td>' +
        '<td>' + esc(r.group) + '</td><td>' + esc(b.name || r.name) + '</td><td>' + esc(b.studentId || '-') + '</td>' +
        '<td>' + r.people + '</td><td class="wrap">' + esc(r.purpose || '') + (r.note ? '<span class="muted"> · 메모: ' + esc(r.note) + '</span>' : '') + '</td>' +
        '<td>' + (r.status === 'pending'
          ? '<button type="button" class="btn primary small" data-act="approved" data-id="' + esc(r.id) + '">승인</button>'
          : '') +
        (active ? '<button type="button" class="btn ghost small" data-act="cancelled" data-id="' + esc(r.id) + '">취소</button>' : '') + '</td></tr>';
    }).join('');
  }

  function downloadCsv() {
    const head = ['날짜', '요일', '교시', '상태', '동아리·모둠', '이름', '학번', '인원', '목적', '선생님 메모', '예약 시각'];
    const lines = [head].concat(visibleRows().map(r => {
      const b = r.booker || {};
      return [r.date, DOW[IR.parseYmd(r.date).getDay()], periodLabel(r.period), STATUS_LABEL[r.status] || r.status,
        r.group, b.name || r.name, b.studentId || '', r.people, r.purpose || '', r.note || '',
        r.createdAt ? new Date(r.createdAt).toLocaleString('ko-KR') : ''];
    }));
    // 엑셀이 수식으로 해석하지 않게 = + - @ 로 시작하는 칸 앞에 ' 를 붙인다
    const cell = v => {
      let s = String(v == null ? '' : v);
      if (/^[=+\-@]/.test(s)) s = "'" + s;
      return '"' + s.replace(/"/g, '""') + '"';
    };
    const csv = '\ufeff' + lines.map(l => l.map(cell).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = '무한상상실_예약_' + $('rFrom').value + '_' + $('rTo').value + '.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  /* ── 승인·반려·취소 ── */
  function onRowAction(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.dataset.id;
    const slot = state.pending.find(r => r.id === id) || state.rows.find(r => r.id === id);
    if (!slot) return;
    state.decide = { id, status: b.dataset.act, slot };
    const titles = { approved: '방과후 사용 승인', rejected: '방과후 요청 반려', cancelled: '예약 취소' };
    const buttons = { approved: '승인', rejected: '반려', cancelled: '예약 취소' };
    $('decideTitle').textContent = titles[b.dataset.act];
    $('decideSlot').textContent = fmtDate(slot.date) + ' · ' + periodLabel(slot.period) + ' · ' + slot.group;
    $('decideSubmit').textContent = buttons[b.dataset.act];
    $('decideSubmit').className = 'btn ' + (b.dataset.act === 'approved' ? 'primary' : 'danger');
    $('dNote').value = '';
    $('dNote').placeholder = b.dataset.act === 'approved' ? '예: 담당 선생님과 함께 사용' : '예: 그 시간에 행사 있음';
    $('decideError').textContent = '';
    $('decideDialog').showModal();
    $('dNote').focus();
  }

  async function submitDecide(e) {
    e.preventDefault();
    const d = state.decide;
    if (!d) return;
    $('decideSubmit').disabled = true;
    try {
      await store.decide(d.id, d.status, $('dNote').value.trim());
      $('decideDialog').close();
      toast({ approved: '승인했습니다.', rejected: '반려했습니다.', cancelled: '예약을 취소했습니다.' }[d.status]);
      loadList();
    } catch (err) {
      $('decideError').textContent = errorText(err);
    } finally {
      $('decideSubmit').disabled = false;
    }
  }

  /* ── 요일별 예약 가능 시간 ── */
  function renderHours() {
    const w = state.draftWeekly || state.settings.weekly;
    const head = '<thead><tr><th scope="col"><span class="sr-only">교시</span></th>' + [1, 2, 3, 4, 5].map(d => '<th scope="col">' + DOW[d] + '</th>').join('') + '</tr></thead>';
    const body = '<tbody>' + PERIODS.map(p => '<tr><th scope="row">' + periodLabel(p) + '</th>' + [1, 2, 3, 4, 5].map(d => {
      const on = w[d][p - 1];
      return '<td><button type="button" class="toggle ' + (on ? 'on' : 'off') + '" data-d="' + d + '" data-p="' + p + '" aria-pressed="' + on + '" aria-label="' + DOW[d] + '요일 ' + periodLabel(p) + '">' +
        (on ? '✓ 가능' : '✕ 불가') + '</button></td>';
    }).join('') + '</tr>').join('') + '</tbody>';
    $('hoursTable').innerHTML = head + body;
  }

  function onHoursClick(e) {
    const b = e.target.closest('.toggle');
    if (!b) return;
    const d = Number(b.dataset.d);
    const p = Number(b.dataset.p);
    state.draftWeekly[d][p - 1] = !state.draftWeekly[d][p - 1];
    markDirty();
    renderHours();
    $('hoursTable').querySelector('[data-d="' + d + '"][data-p="' + p + '"]').focus();
  }

  function setAllHours(on) {
    for (let d = 1; d <= 5; d++) state.draftWeekly[d] = PERIODS.map(() => on);
    markDirty();
    renderHours();
  }

  function markDirty() {
    state.draftDirty = true;
    $('hoursState').textContent = '저장하지 않은 변경이 있습니다.';
  }

  async function saveHours() {
    $('saveHours').disabled = true;
    $('hoursState').textContent = '저장하는 중…';
    try {
      await saveAll({ weekly: state.draftWeekly });
      state.draftDirty = false;
      $('hoursState').textContent = '저장했습니다.';
    } catch (e) {
      $('hoursState').textContent = errorText(e);
    } finally {
      $('saveHours').disabled = false;
    }
  }

  /* ── 날짜 막기 ── */
  function renderBlocks() {
    const today = ymd(new Date());
    const entries = Object.entries(state.settings.blocked).filter(([d]) => d >= today).sort(([a], [b]) => a.localeCompare(b));
    const box = $('blockList');
    if (!entries.length) { box.innerHTML = '<li class="empty">막아 둔 날짜가 없습니다.</li>'; return; }
    box.innerHTML = entries.map(([d, b]) => {
      const all = b.periods.length === PERIODS.length;
      return '<li><div><strong>' + fmtDate(d) + '</strong> <span>' + (all ? '하루 전체' : b.periods.map(periodLabel).join(', ')) + '</span>' +
        (b.reason ? ' <span class="muted">· ' + esc(b.reason) + '</span>' : '') + '</div>' +
        '<button type="button" class="btn ghost small" data-date="' + d + '">해제</button></li>';
    }).join('');
  }

  async function addBlock(e) {
    e.preventDefault();
    const date = $('bDate').value;
    const periods = Array.from($('bPeriods').querySelectorAll('input:checked')).map(i => Number(i.value));
    $('blockError').textContent = '';
    if (!date) { $('blockError').textContent = '날짜를 고르세요.'; return; }
    if (date < ymd(new Date())) { $('blockError').textContent = '지난 날짜는 막을 필요가 없습니다.'; return; }
    if (!periods.length) { $('blockError').textContent = '막을 시간을 하나 이상 고르세요.'; return; }
    const blocked = JSON.parse(JSON.stringify(state.settings.blocked));
    const prev = blocked[date] ? blocked[date].periods : [];
    blocked[date] = { periods: Array.from(new Set(prev.concat(periods))).sort((a, b) => a - b), reason: $('bReason').value.trim() || (blocked[date] && blocked[date].reason) || '' };
    try {
      await saveAll({ blocked });
      const clash = state.rows.filter(r => r.date === date && periods.includes(r.period) && ACTIVE.includes(r.status)).length;
      toast(clash ? '막았습니다. 이 시간에 이미 예약 ' + clash + '건이 있으니 예약 현황에서 확인하세요.' : '막았습니다.');
      $('bAll').checked = false;
      $('bPeriods').querySelectorAll('input').forEach(i => { i.checked = false; });
      $('bReason').value = '';
    } catch (err) {
      $('blockError').textContent = errorText(err);
    }
  }

  async function removeBlock(e) {
    const b = e.target.closest('[data-date]');
    if (!b) return;
    const blocked = JSON.parse(JSON.stringify(state.settings.blocked));
    delete blocked[b.dataset.date];
    try { await saveAll({ blocked }); toast('해제했습니다.'); }
    catch (err) { showError(errorText(err)); }
  }

  /* ── 기본 설정 ── */
  function fillSettingsForm() {
    if (state.settingsDirty) return;
    const s = state.settings;
    $('sNotice').value = s.notice;
    $('sRules').value = s.rules;
    $('sAhead').value = s.daysAhead;
    $('sLimit').value = s.weeklyLimit;
    PERIODS.forEach(p => { $('sTime' + p).value = s.times[p - 1]; });
    if (!state.settingsWatching) {
      state.settingsWatching = true;
      $('settingsForm').addEventListener('input', () => { state.settingsDirty = true; $('settingsState').textContent = '저장하지 않은 변경이 있습니다.'; });
    }
  }

  async function saveSettingsForm(e) {
    e.preventDefault();
    $('settingsError').textContent = '';
    const ahead = Number($('sAhead').value);
    const limit = Number($('sLimit').value);
    if (!$('sRules').value.trim()) { $('settingsError').textContent = '이용 에티켓을 한 줄 이상 적어 주세요.'; $('sRules').focus(); return; }
    if (!Number.isInteger(ahead) || ahead < 1 || ahead > 60) { $('settingsError').textContent = '예약 가능 기간은 1~60일입니다.'; $('sAhead').focus(); return; }
    if (!Number.isInteger(limit) || limit < 0 || limit > 20) { $('settingsError').textContent = '주간 한도는 0~20입니다.'; $('sLimit').focus(); return; }
    $('settingsState').textContent = '저장하는 중…';
    try {
      await saveAll({
        notice: $('sNotice').value.trim(),
        rules: $('sRules').value.trim(),
        daysAhead: ahead,
        weeklyLimit: limit,
        times: PERIODS.map(p => $('sTime' + p).value.trim())
      });
      state.settingsDirty = false;
      $('settingsState').textContent = '저장했습니다.';
    } catch (err) {
      $('settingsState').textContent = '';
      $('settingsError').textContent = errorText(err);
    }
  }

  // 설정 문서는 항상 통째로 저장한다(학생 쪽 보안 규칙이 모든 칸을 읽기 때문)
  async function saveAll(patch) {
    const s = Object.assign({}, state.settings, patch);
    const today = ymd(new Date());
    const blocked = {};
    Object.entries(s.blocked).forEach(([d, b]) => { if (d >= today) blocked[d] = { periods: b.periods.map(Number), reason: String(b.reason || '') }; });
    const weekly = {};
    for (let d = 1; d <= 5; d++) weekly[String(d)] = PERIODS.map((_, i) => s.weekly[d][i] === true);
    await store.saveSettings({
      weekly, blocked,
      notice: s.notice, rules: s.rules,
      daysAhead: s.daysAhead, weeklyLimit: s.weeklyLimit,
      times: s.times.map(String)
    });
  }

  /* ── 공통 ── */
  function showError(msg) {
    const box = $('adminError');
    box.hidden = false;
    box.textContent = msg;
  }

  function errorText(e) {
    const c = e && e.code;
    if (c === 'timeout' || c === 'network') return '서버 응답이 없습니다. 인터넷 연결을 확인하고 다시 시도하세요.';
    if (c === 'denied') return '권한이 없습니다. admins 컬렉션에 이 계정 이메일이 있는지, 보안 규칙을 게시했는지 확인하세요.';
    if (c === 'auth') return e.message || '로그인에 실패했습니다.';
    if (c === 'gone') return '없는 예약입니다. 목록을 새로 불러오세요.';
    if (c === 'storage') return '브라우저 저장 공간에 쓸 수 없습니다.';
    return '처리하지 못했습니다.' + (e && e.message ? ' (' + e.message + ')' : '');
  }

  let toastTimer = null;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
  }

  init();
})();
