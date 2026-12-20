/*
  저장소 어댑터 — 화면 코드는 IRStore만 부른다.
  · 체험 모드(설정 없음): localStorage
  · Firebase 모드: Firestore + Auth(학생은 익명, 선생님은 Google)
  두 모드 모두 같은 함수 이름과 오류 코드(taken, closed, pin, limit, timeout, auth, network)를 쓴다.
*/
(function () {
  'use strict';
  const { ACTIVE, slotId, maskName, normalizeSettings, cellState, codedError } = window.IR;
  const SDK = 'https://www.gstatic.com/firebasejs/12.15.0/';
  const TIMEOUT_MS = 12000;

  function withTimeout(promise, ms) {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(codedError('timeout', '서버 응답이 없습니다.')), ms || TIMEOUT_MS); })
    ]).finally(() => clearTimeout(timer));
  }

  function bookingFields(input) {
    return {
      date: input.date,
      period: input.period,
      group: input.group.trim(),
      people: input.people,
      purpose: input.purpose.trim()
    };
  }

  /* ───────── 체험 모드 ───────── */
  function demoStore() {
    const KEY = 'imagination-room-demo-v1';
    const listeners = new Set();
    let data = load();

    function load() {
      try {
        const d = JSON.parse(localStorage.getItem(KEY) || 'null');
        if (d && d.slots && d.bookers) return d;
      } catch (e) { /* 깨진 값은 새로 시작 */ }
      return { settings: null, slots: {}, bookers: {}, cancels: {} };
    }
    function save() {
      try { localStorage.setItem(KEY, JSON.stringify(data)); }
      catch (e) { throw codedError('storage', '브라우저 저장 공간에 쓸 수 없습니다.'); }
      notify();
    }
    function notify() { listeners.forEach(fn => fn()); }
    window.addEventListener('storage', e => { if (e.key === KEY) { data = load(); notify(); } });

    function settingsNow() { return normalizeSettings(data.settings); }
    function sub(fn) { listeners.add(fn); fn(); return () => listeners.delete(fn); }
    const nowIso = () => new Date().toISOString();

    return {
      mode: 'demo',
      watchSettings(cb) {
        // 체험 모드는 설정을 저장하기 전에도 기본값으로 바로 써 볼 수 있다
        return sub(() => cb(settingsNow(), { saved: !!data.settings }));
      },
      watchSlots(from, to, cb) {
        return sub(() => {
          const out = {};
          Object.entries(data.slots).forEach(([id, s]) => { if (s.date >= from && s.date <= to) out[id] = s; });
          cb(out);
        });
      },
      async getSlots(ids) {
        const out = {};
        ids.forEach(id => { if (data.slots[id]) out[id] = data.slots[id]; });
        return out;
      },
      async book(input) {
        data = load();
        const id = slotId(input.date, input.period);
        const cur = data.slots[id];
        if (cur && ACTIVE.includes(cur.status)) throw codedError('taken');
        const st = cellState(settingsNow(), null, input.date, input.period, new Date());
        if (st.kind !== 'open') throw codedError('closed');
        const t = nowIso();
        data.slots[id] = Object.assign(bookingFields(input), {
          name: maskName(input.name),
          status: input.period === window.IR.AFTER ? 'pending' : 'booked',
          ownerUid: 'demo', createdAt: t, updatedAt: t
        });
        data.bookers[id] = {
          date: input.date, period: input.period, group: input.group.trim(),
          name: input.name.trim(), studentId: input.studentId, pin: input.pin, ownerUid: 'demo', createdAt: t
        };
        save();
        return { id, status: data.slots[id].status };
      },
      async cancel(id, pin) {
        data = load();
        const s = data.slots[id];
        if (!s || !ACTIVE.includes(s.status)) throw codedError('gone');
        if (!data.bookers[id] || data.bookers[id].pin !== pin) throw codedError('pin');
        s.status = 'cancelled';
        s.updatedAt = nowIso();
        save();
      },

      /* 관리 화면 */
      watchAdmin(cb) { cb({ state: 'admin', email: '체험 모드' }); return () => {}; },
      async signIn() {},
      async signOut() {},
      async listBookings(from, to) {
        data = load();
        return Object.entries(data.slots)
          .filter(([, s]) => s.date >= from && s.date <= to)
          .map(([id, s]) => Object.assign({ id }, s, { booker: data.bookers[id] || null }));
      },
      watchPending(cb) {
        return sub(() => {
          cb(Object.entries(data.slots)
            .filter(([, s]) => s.status === 'pending')
            .map(([id, s]) => Object.assign({ id }, s, { booker: data.bookers[id] || null })));
        });
      },
      async decide(id, status, note) {
        data = load();
        const s = data.slots[id];
        if (!s) throw codedError('gone');
        s.status = status;
        s.note = note || '';
        s.updatedAt = nowIso();
        save();
      },
      async saveSettings(next) {
        data = load();
        data.settings = next;
        save();
      }
    };
  }

  /* ───────── Firebase 모드 ───────── */
  function firebaseStore(config) {
    let sdkPromise = null;

    function sdk() {
      if (!sdkPromise) {
        sdkPromise = withTimeout(Promise.all([
          import(SDK + 'firebase-app.js'),
          import(SDK + 'firebase-auth.js'),
          import(SDK + 'firebase-firestore.js')
        ]), 15000).then(([appMod, authMod, fs]) => {
          const app = appMod.initializeApp(config);
          return { app, auth: authMod.getAuth(app), db: fs.getFirestore(app), A: authMod, F: fs };
        }).catch(err => {
          sdkPromise = null;
          throw err.code === 'timeout' ? err : codedError('network', 'Firebase를 불러오지 못했습니다.');
        });
      }
      return sdkPromise;
    }

    function mapError(err) {
      if (err && err.code && !String(err.code).includes('/') && ['timeout', 'network', 'taken', 'closed', 'pin', 'gone', 'limit'].includes(err.code)) return err;
      const c = String(err && err.code || '');
      if (c === 'auth/operation-not-allowed' || c === 'auth/admin-restricted-operation') return codedError('auth', 'Firebase 콘솔에서 로그인 방식을 켜야 합니다.');
      if (c === 'auth/unauthorized-domain') return codedError('auth', '이 주소(' + location.hostname + ')는 Firebase 로그인 허용 목록에 없습니다. 콘솔 Authentication → 설정 → 승인된 도메인에 추가하세요.');
      if (c.startsWith('auth/')) return codedError('auth', '로그인에 실패했습니다. (' + c + ')');
      if (c === 'permission-denied' || c === 'firestore/permission-denied') return codedError('denied');
      if (c === 'unavailable' || c === 'deadline-exceeded') return codedError('network');
      return codedError('unknown', (err && err.message) || '알 수 없는 오류');
    }

    async function studentUser() {
      const s = await sdk();
      if (s.auth.currentUser) return s.auth.currentUser;
      try {
        const cred = await withTimeout(s.A.signInAnonymously(s.auth));
        return cred.user;
      } catch (e) { throw mapError(e); }
    }

    function mapSnap(snap) {
      const out = {};
      snap.forEach(d => {
        const v = d.data();
        out[d.id] = Object.assign({}, v, {
          createdAt: v.createdAt && v.createdAt.toDate ? v.createdAt.toDate().toISOString() : v.createdAt,
          updatedAt: v.updatedAt && v.updatedAt.toDate ? v.updatedAt.toDate().toISOString() : v.updatedAt
        });
      });
      return out;
    }

    // onSnapshot 구독을 SDK 로딩이 끝난 뒤에 건다. 반환값은 즉시 쓸 수 있는 해제 함수.
    function lazyWatch(start, onError) {
      let unsub = null;
      let stopped = false;
      sdk().then(s => { if (!stopped) unsub = start(s); }).catch(e => onError && onError(mapError(e)));
      return () => { stopped = true; if (unsub) unsub(); };
    }

    return {
      mode: 'firebase',
      watchSettings(cb, onError) {
        return lazyWatch(({ db, F }) => F.onSnapshot(F.doc(db, 'config', 'settings'),
          d => cb(d.exists() ? normalizeSettings(d.data()) : null, { saved: d.exists(), raw: d.exists() ? d.data() : null }),
          e => onError && onError(mapError(e))), onError);
      },
      watchSlots(from, to, cb, onError) {
        return lazyWatch(({ db, F }) => F.onSnapshot(
          F.query(F.collection(db, 'slots'), F.where('date', '>=', from), F.where('date', '<=', to)),
          snap => cb(mapSnap(snap)),
          e => onError && onError(mapError(e))), onError);
      },
      async getSlots(ids) {
        const { db, F } = await sdk();
        const out = {};
        const docs = await withTimeout(Promise.all(ids.map(id => F.getDoc(F.doc(db, 'slots', id)))));
        docs.forEach(d => { if (d.exists()) out[d.id] = d.data(); });
        return out;
      },
      async book(input) {
        const user = await studentUser();
        const { db, F } = await sdk();
        const id = slotId(input.date, input.period);
        const batch = F.writeBatch(db);
        const ts = F.serverTimestamp();
        const status = input.period === window.IR.AFTER ? 'pending' : 'booked';
        batch.set(F.doc(db, 'slots', id), Object.assign(bookingFields(input), {
          name: maskName(input.name), status, ownerUid: user.uid, createdAt: ts, updatedAt: ts
        }));
        batch.set(F.doc(db, 'bookers', id), {
          date: input.date, period: input.period, group: input.group.trim(),
          name: input.name.trim(), studentId: input.studentId, pin: input.pin, ownerUid: user.uid, createdAt: ts
        });
        try {
          await withTimeout(batch.commit());
          return { id, status };
        } catch (e) {
          const m = mapError(e);
          if (m.code !== 'denied') throw m;
          // 규칙에 막혔다면: 그사이 누가 먼저 잡았는지, 시간이 닫혔는지 구분해서 알린다
          try {
            const d = await withTimeout(F.getDocFromServer(F.doc(db, 'slots', id)), 6000);
            if (d.exists() && ACTIVE.includes(d.data().status)) throw codedError('taken');
          } catch (inner) { if (inner.code === 'taken') throw inner; }
          throw codedError('closed');
        }
      },
      async cancel(id, pin) {
        const user = await studentUser();
        const { db, F } = await sdk();
        const batch = F.writeBatch(db);
        // 비밀번호는 공개 문서(slots)에 남기지 않고, 선생님만 읽는 cancelRequests에 적어 규칙이 대조한다
        batch.set(F.doc(db, 'cancelRequests', id), { pin, at: F.serverTimestamp(), uid: user.uid });
        batch.update(F.doc(db, 'slots', id), { status: 'cancelled', updatedAt: F.serverTimestamp() });
        try { await withTimeout(batch.commit()); }
        catch (e) { const m = mapError(e); throw m.code === 'denied' ? codedError('pin') : m; }
      },

      /* 관리 화면 */
      watchAdmin(cb) {
        return lazyWatch(({ auth, db, A, F }) => A.onAuthStateChanged(auth, async user => {
          if (!user || user.isAnonymous) { cb({ state: 'signedOut' }); return; }
          cb({ state: 'checking', email: user.email });
          try {
            const d = await withTimeout(F.getDoc(F.doc(db, 'admins', String(user.email))));
            cb({ state: d.exists() ? 'admin' : 'notAdmin', email: user.email });
          } catch (e) {
            const m = mapError(e);
            cb({ state: m.code === 'denied' ? 'notAdmin' : 'error', email: user.email, error: m });
          }
        }), e => cb({ state: 'error', error: e }));
      },
      async signIn() {
        const { auth, A } = await sdk();
        try { await A.signInWithPopup(auth, new A.GoogleAuthProvider()); }
        catch (e) { if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') throw mapError(e); }
      },
      async signOut() { const { auth, A } = await sdk(); await A.signOut(auth); },
      async listBookings(from, to) {
        const { db, F } = await sdk();
        try {
          const [slots, bookers] = await withTimeout(Promise.all([
            F.getDocs(F.query(F.collection(db, 'slots'), F.where('date', '>=', from), F.where('date', '<=', to))),
            F.getDocs(F.query(F.collection(db, 'bookers'), F.where('date', '>=', from), F.where('date', '<=', to)))
          ]));
          const bk = mapSnap(bookers);
          return Object.entries(mapSnap(slots)).map(([id, s]) => Object.assign({ id }, s, { booker: bk[id] || null }));
        } catch (e) { throw mapError(e); }
      },
      watchPending(cb, onError) {
        return lazyWatch(({ db, F }) => F.onSnapshot(
          F.query(F.collection(db, 'slots'), F.where('status', '==', 'pending')),
          async snap => {
            const rows = Object.entries(mapSnap(snap)).map(([id, s]) => Object.assign({ id }, s, { booker: null }));
            try {
              const docs = await withTimeout(Promise.all(rows.map(r => F.getDoc(F.doc(db, 'bookers', r.id)))));
              docs.forEach((d, i) => { rows[i].booker = d.exists() ? d.data() : null; });
            } catch (e) { /* 이름을 못 읽어도 요청 목록은 보여 준다 */ }
            cb(rows);
          },
          e => onError && onError(mapError(e))), onError);
      },
      async decide(id, status, note) {
        const { db, F } = await sdk();
        try {
          await withTimeout(F.updateDoc(F.doc(db, 'slots', id), { status, note: note || '', updatedAt: F.serverTimestamp() }));
        } catch (e) { throw mapError(e); }
      },
      async saveSettings(next) {
        const { db, F } = await sdk();
        try { await withTimeout(F.setDoc(F.doc(db, 'config', 'settings'), next)); }
        catch (e) { throw mapError(e); }
      }
    };
  }

  window.IRStore = window.IR_FIREBASE_CONFIG ? firebaseStore(window.IR_FIREBASE_CONFIG) : demoStore();
})();
