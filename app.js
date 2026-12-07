// 근태카드 — GitHub Pages + Firebase(Auth, Firestore)
import config from "./firebase-config.js";

const FB = "https://www.gstatic.com/firebasejs/10.12.2/";
const params = new URLSearchParams(location.search);
const DEMO = params.has("demo") || !config || !config.apiKey || String(config.apiKey).startsWith("YOUR");

const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const pad = (n) => String(n).padStart(2, "0");
const dkey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const mkey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const toMin = (t) => { if (!t) return null; const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const fmtH = (h) => (Math.round(h * 10) / 10).toString().replace(/\.0$/, "");
const DOW = ["일", "월", "화", "수", "목", "금", "토"];

// 2026 대한민국 공휴일 (대체공휴일 포함)
const HOLIDAYS = {
  "2026-01-01": "신정", "2026-02-16": "설날", "2026-02-17": "설날", "2026-02-18": "설날",
  "2026-03-01": "삼일절", "2026-03-02": "대체공휴일", "2026-05-05": "어린이날",
  "2026-05-24": "부처님오신날", "2026-05-25": "대체공휴일", "2026-06-03": "지방선거", "2026-06-06": "현충일",
  "2026-08-15": "광복절", "2026-08-17": "대체공휴일", "2026-09-24": "추석", "2026-09-25": "추석", "2026-09-26": "추석",
  "2026-10-03": "개천절", "2026-10-05": "대체공휴일", "2026-10-09": "한글날", "2026-12-25": "성탄절",
  // 2027년 (우주항공청 2027년도 월력요항 기준: 설날 2/7(일)이라 연휴 2/6~9, 노동절·제헌절은 공휴일이 되어 토요일이면 다음 월요일 대체공휴일)
  "2027-01-01": "신정", "2027-02-06": "설날", "2027-02-07": "설날", "2027-02-08": "설날", "2027-02-09": "대체공휴일",
  "2027-03-01": "삼일절", "2027-05-01": "노동절", "2027-05-03": "대체공휴일", "2027-05-05": "어린이날", "2027-05-13": "부처님오신날",
  "2027-06-06": "현충일", "2027-07-17": "제헌절", "2027-07-19": "대체공휴일", "2027-08-15": "광복절", "2027-08-16": "대체공휴일",
  "2027-09-14": "추석", "2027-09-15": "추석", "2027-09-16": "추석", "2027-10-03": "개천절", "2027-10-04": "대체공휴일",
  "2027-10-09": "한글날", "2027-10-11": "대체공휴일", "2027-12-25": "성탄절", "2027-12-27": "대체공휴일",
};
const TYPES = { work: "근무", am: "오전반차", pm: "오후반차", leave: "연차", holiday: "특근", trip: "출장" };
const LEAVE_DAYS = { leave: 1, am: 0.5, pm: 0.5 };
const isLeave = (t) => t in LEAVE_DAYS;
const LEAVE_PARTS = { leave: [["연차", 0]], am: [["오전", 0], ["반차", 1]], pm: [["오후", 0], ["반차", 1]] };
const OT_CHIPS = [1, 2, 3, 4, 5]; // 잔업은 보통 1시간 단위. 0·30분 단위는 아래 −/+ 로 조절, 퇴근 시각으로 자동 계산도 됨
const HW_CHIPS = [2, 4, 6, 8, 9, 10];
// 연봉직: 주말·공휴일 특근은 출근·퇴근 시각이 아니라 일한 시간을 1시간 단위로 직접 올림
const SAL_HW_CHIPS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
// 퇴근 시각 없이 특근 시간만 있는 기록도 일한 날로 봄 (연봉직 특근)
const worked = (v) => !!v && v.type !== "leave" && (!!v.out || (v.type === "holiday" && v.hw > 0));
// 근무조건: 08:00~17:00 (점심 12:00~13:00, 8시간), 잔업은 17:30부터 30분 단위
const DEFAULT_STD = { start: "08:00", end: "17:00", otStart: "17:30" };
const LUNCH = ["12:00", "13:00"];
const stdOf = (uid) => ({ ...DEFAULT_STD, ...(docOf(uid).std || {}) });
// 자동 출근 시각: 기록된 값 > 오전반차 13:00 > 정규 출근
const autoIn = (e, std) => (e && e.in) || (e && e.type === "am" ? "13:00" : (std || DEFAULT_STD).start);
// 주말·공휴일 = 특근일
const isOffDay = (k) => { const [y, m, d] = k.split("-").map(Number); const w = new Date(y, m - 1, d).getDay(); return w === 0 || w === 6 || !!HOLIDAYS[k]; };
// 퇴근을 안 찍은 지난 평일은 정규 근무(정규 출근~17:00 퇴근, 잔업 0)로 간주. 연차·반차·특근·주말·공휴일은 제외.
// 그 사람의 첫 기록일부터만 적용(가입 전 날짜는 세지 않음). 실제 기록은 만들지 않고 계산할 때만 사용.
function effDay(uid, k, e) {
  if (e && (e.out || e.type === "leave" || e.type === "am" || e.type === "pm" || e.type === "holiday")) return e;
  if (isOffDay(k) || k >= dkey(new Date())) return e;
  const keys = Object.keys(docOf(uid).days); if (!keys.length) return e;
  const first = keys.reduce((a, b) => (a < b ? a : b)); if (k < first) return e;
  const std = stdOf(uid);
  return { ...(e || {}), type: (e && e.type) || "work", in: (e && e.in) || std.start, out: std.end, ot: 0, auto: true };
}

// ---------------- state ----------------
const S = {
  mode: DEMO ? "demo" : "firebase",
  myId: null, myEmail: "", isAdmin: false,
  docs: {}, access: null, requests: [],
  viewUid: null, tab: "me", stale: false,
  month: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
};
const docOf = (uid) => S.docs[uid] || { site: "", nick: "", name: "", std: { ...DEFAULT_STD }, days: {} };
const nameOf = (uid) => docOf(uid).nick || docOf(uid).name || (uid === S.myId ? "나" : "이름 없음");
const canWrite = (uid) => uid === S.myId || S.isAdmin;

// ---------------- store: demo ----------------
const DEMO_KEY = "geuntae-demo-v4";
function demoStore() {
  let data;
  try { data = JSON.parse(localStorage.getItem(DEMO_KEY) || "null"); } catch (_) { data = null; }
  if (!data) data = buildDemo();
  const persist = () => { try { localStorage.setItem(DEMO_KEY, JSON.stringify(data)); } catch (_) {} };
  persist();
  let listener = () => {};
  const emit = () => listener(JSON.parse(JSON.stringify(data)));
  return {
    subscribe(cb) { listener = cb; emit(); },
    async saveDay(uid, date, entry) {
      data[uid] = data[uid] || { days: {} };
      if (entry === null) delete data[uid].days[date]; else data[uid].days[date] = entry;
      persist(); emit();
    },
    async saveProfile(uid, patch) { data[uid] = { ...(data[uid] || { days: {} }), ...patch }; persist(); emit(); },
    reset() { try { localStorage.removeItem(DEMO_KEY); } catch (_) {} location.reload(); },
  };
}
function buildDemo() {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth();
  const mk = (seed, site, name, pattern) => {
    const days = {};
    for (let d = 1; d < now.getDate(); d++) {
      const dt = new Date(y, m, d), k = dkey(dt), w = dt.getDay();
      if (w === 0 || w === 6 || HOLIDAYS[k]) continue;
      const p = pattern[(d + seed) % pattern.length];
      if (p === "leave") { days[k] = { type: "leave" }; continue; }
      if (p === "am") { days[k] = { type: "am", in: "13:00", out: "17:05", ot: 0 }; continue; }
      if (p === "pm") { days[k] = { type: "pm", in: "08:00", out: "12:00", ot: 0 }; continue; }
      days[k] = { type: "work", in: `07:${pad(40 + ((d * 7 + seed) % 19))}`, out: p, ot: suggestOT(p, DEFAULT_STD) };
    }
    return { name, nick: "", site, std: { ...DEFAULT_STD }, days };
  };
  const A = ["17:05", "19:40", "18:35", "17:10", "20:45", "leave", "17:02", "am", "19:30"];
  const data = {
    demo_me: mk(1, "예시) 한빛전자 평택공장", "예시 사용자", A),
    demo_b: mk(3, "예시) 대성정밀 2공장", "김상주", A.slice().reverse()),
    demo_c: mk(5, "예시) 한빛전자 평택공장", "이현장", A),
    demo_d: mk(7, "", "박정비", ["17:05", "18:40", "17:10", "leave", "19:35", "17:02", "18:05"]),
    demo_e: mk(2, "", "최설비", ["18:35", "17:05", "20:10", "17:00", "pm", "17:20", "19:00"]),
  };
  // 주말 특근 예시: 이번 달 첫 토요일
  for (let d = 1; d < now.getDate(); d++) {
    const dt = new Date(y, m, d);
    if (dt.getDay() === 6) { data.demo_b.days[dkey(dt)] = { type: "holiday", in: "08:00", out: "15:10", hw: holidayHours("08:00", "15:10", DEFAULT_STD) }; break; }
  }
  data.demo_b.days[dkey(now)] = { type: "work", in: "07:52" };
  data.demo_c.days[dkey(now)] = { type: "work", in: "07:49", out: "19:05", ot: suggestOT("19:05", DEFAULT_STD) };
  return data;
}

// ---------------- store: firebase ----------------
let store = null, FBX = null;
async function firebaseBoot() {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(FB + "firebase-app.js"), import(FB + "firebase-auth.js"), import(FB + "firebase-firestore.js"),
  ]);
  const app = initializeApp(config);
  const auth = A.getAuth(app);
  auth.languageCode = "ko";
  await A.setPersistence(auth, A.browserLocalPersistence); // 로그아웃 전까지 로그인 유지
  let db;
  try { db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }); }
  catch (_) { db = F.getFirestore(app); }
  FBX = { A, F, auth, db };

  store = {
    subscribe(cb) {
      return F.onSnapshot(F.collection(db, "att"), { includeMetadataChanges: true }, (snap) => {
        const out = {};
        snap.docs.forEach((d) => { out[d.id] = d.data(); });
        S.stale = snap.metadata.fromCache && !navigator.onLine;
        S.cacheOnly = snap.metadata.fromCache;
        cb(out);
      }, (err) => { console.error(err); S.stale = true; toast("기록을 불러오지 못했습니다. 권한 또는 네트워크를 확인하세요."); render(); });
    },
    saveDay(uid, date, entry) {
      const ref = F.doc(db, "att", uid);
      const path = new F.FieldPath("days", date);
      const p = entry === null ? F.updateDoc(ref, path, F.deleteField())
        : F.updateDoc(ref, path, entry).catch((e) => {
            if (e.code === "not-found") return F.setDoc(ref, { days: { [date]: entry } }, { merge: true });
            throw e;
          });
      return p;
    },
    saveProfile(uid, patch) { return F.setDoc(F.doc(db, "att", uid), patch, { merge: true }); },
  };

  A.onAuthStateChanged(auth, (u) => {
    stopAll();
    if (!u) { showGate("login"); return; }
    S.myId = u.uid; S.myEmail = (u.email || "").toLowerCase(); S.viewUid = u.uid;
    S._user = u;
    showGate("loading");
    const accRef = F.doc(db, "config", "access");
    unsubs.push(F.onSnapshot(accRef, (snap) => {
      if (!snap.exists()) { S.access = null; showGate("setup"); return; }
      const acc = snap.data();
      S.access = { admins: (acc.admins || []).map((x) => x.toLowerCase()), members: (acc.members || []).map((x) => x.toLowerCase()) };
      S.isAdmin = S.access.admins.includes(S.myEmail);
      const member = S.isAdmin || S.access.members.includes(S.myEmail);
      if (!member) {
        // 승인 요청: 본인이 이름을 입력해서 보냄 (이미 보냈으면 보낸 이름을 보여줌)
        F.getDoc(F.doc(db, "requests", u.uid)).then((r) => { S.myRequest = r.exists() ? r.data() : null; showGate("pending"); })
          .catch(() => { S.myRequest = null; showGate("pending"); });
        return;
      }
      startApp();
    }, (err) => { console.error(err); showGate("error", err.code); }));
  });
}
const unsubs = []; let appStarted = false;
function stopAll() { while (unsubs.length) { try { unsubs.pop()(); } catch (_) {} } appStarted = false; }

function startApp() {
  if (appStarted) { render(); return; }
  appStarted = true;
  showGate(null);
  if (S.mode === "firebase") {
    const u = S._user, { F, db } = FBX;
    store.saveProfile(u.uid, { name: u.displayName || "", email: u.email || "" }).catch(() => {});
    let asked = false;
    unsubs.push(store.subscribe((docs) => {
      S.docs = normalize(docs); render();
      if (!S.cacheOnly) repairMisreadOut();
      // 표시 이름이 아직 없으면: 승인 요청 때 입력한 이름이 있으면 그걸 쓰고(다시 묻지 않음), 없을 때만 한 번 입력받음
      // (관리자가 '승인' 버튼 대신 이메일로 직접 추가한 경우에도 이름을 두 번 입력하지 않게)
      if (!asked && !S.cacheOnly && S.docs[S.myId] && !S.docs[S.myId].nick) {
        asked = true;
        const reqRef = F.doc(db, "requests", u.uid);
        F.getDoc(reqRef).then((r) => {
          const nm = r.exists() ? String(r.data().name || "").trim() : "";
          if (nm) { saveProfile(S.myId, { nick: nm }); F.deleteDoc(reqRef).catch(() => {}); }
          else openName(true);
        }).catch(() => openName(true));
      }
    }));
    if (S.isAdmin) {
      unsubs.push(F.onSnapshot(F.collection(db, "requests"), (snap) => {
        S.requests = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
        render();
      }, () => {}));
    }
  } else {
    store.subscribe((docs) => { S.docs = normalize(docs); render(); repairMisreadOut(); });
  }
}
// ERP 붙여넣기에서 출근 시각만 있는 줄을 퇴근으로 잘못 저장한 기록 바로잡기
// (평일 근무인데 퇴근이 06:00~12:00이고 출근보다 이르면 실제 퇴근일 수 없음 → 그 시각을 출근으로, 퇴근·잔업은 비움)
// 본인 기록(관리자는 모두)만, 한 번 고친 날은 다시 보지 않음
const repaired = new Set();
function repairMisreadOut() {
  Object.keys(S.docs).forEach((uid) => {
    if (!canWrite(uid)) return;
    Object.entries(S.docs[uid].days).forEach(([k, e]) => {
      const key = uid + k;
      if (repaired.has(key) || !e || !e.out || !e.in) return;
      if (e.type && e.type !== "work" && e.type !== "trip") return;
      const o = toMin(e.out), i = toMin(e.in);
      if (o == null || i == null || o < 6 * 60 || o >= 12 * 60 || o >= i) return;
      repaired.add(key);
      const fixed = clean({ ...e, in: e.out, out: null, ot: null });
      saveDay(uid, k, fixed);
    });
  });
}
function normalize(docs) {
  const out = {};
  Object.entries(docs).forEach(([uid, v]) => {
    out[uid] = { name: v.name || "", nick: v.nick || "", site: v.site || "", email: v.email || "", std: v.std || { ...DEFAULT_STD }, salary: !!v.salary,
      days: Object.fromEntries(Object.entries(v.days || {}).filter(([, x]) => x)) };
  });
  return out;
}

// ---------------- writes ----------------
const queues = {};
function saveDay(uid, date, entry) {
  const cur = docOf(uid), days = { ...cur.days };
  if (entry === null) delete days[date]; else days[date] = entry;
  S.docs[uid] = { ...cur, days }; render();
  return enqueue(uid, () => store.saveDay(uid, date, entry));
}
function saveProfile(uid, patch) {
  S.docs[uid] = { ...docOf(uid), ...patch }; render();
  return enqueue(uid, () => store.saveProfile(uid, patch));
}
function enqueue(uid, fn) {
  const p = (queues[uid] || Promise.resolve()).then(fn).catch((err) => {
    console.error(err);
    toast(err && err.code === "permission-denied" ? "저장 권한이 없습니다. 관리자에게 멤버 승인을 요청하세요." : "저장하지 못했습니다. 네트워크를 확인하고 다시 눌러주세요.");
  });
  queues[uid] = p; return p;
}

// 잔업: 잔업 시작(17:30)부터 퇴근 시각까지, 30분 단위 내림. 예) 18:35 퇴근 → 65분 → 1시간
function suggestOT(outT, std) {
  const st = toMin((std && std.otStart) || DEFAULT_STD.otStart), o = toMin(outT);
  if (o == null || st == null) return 0;
  let diff = o - st; if (diff < 0 && o < 6 * 60) diff += 24 * 60; // 자정 이후 퇴근
  return diff < 30 ? 0 : Math.floor(diff / 30) * 0.5;
}
// 특근: 출근~퇴근 중 점심(12~13)과 17:00~17:30 휴게를 빼고 30분 단위 내림
function holidayHours(inT, outT, std) {
  const a = toMin(inT); let b = toMin(outT);
  if (a == null || b == null) return 0;
  if (b <= a) b += 24 * 60;
  const overlap = (s, e) => Math.max(0, Math.min(b, e) - Math.max(a, s));
  const s = std || DEFAULT_STD;
  let mins = b - a - overlap(toMin(LUNCH[0]), toMin(LUNCH[1])) - overlap(toMin(s.end), toMin(s.otStart));
  return mins < 30 ? 0 : Math.floor(mins / 30) * 0.5;
}

// ---------------- gate screens ----------------
function inAppBrowser() {
  const ua = navigator.userAgent;
  if (/KAKAOTALK/i.test(ua)) return "kakao";
  if (/NAVER|Instagram|FBAN|FBAV|Line\/|DaumApps|everytimeApp|BAND/i.test(ua)) return "other";
  return null;
}
function showGate(kind, code) {
  const gate = $("#gate"), app = $("#app");
  if (!kind) { gate.hidden = true; app.hidden = false; return; }
  gate.hidden = false; app.hidden = true;
  const title = $("#gate-title"), msg = $("#gate-msg"), mail = $("#gate-mail"), foot = $("#gate-foot");
  const g = $("#btn-google"), setup = $("#btn-setup"), lo = $("#btn-gate-logout"), ia = $("#inapp"), nf = $("#gate-name");
  [g, setup, lo, mail, ia, nf].forEach((x) => (x.hidden = true));
  foot.textContent = "";
  mail.textContent = S.myEmail;
  if (kind === "loading") { title.textContent = "근태카드"; msg.textContent = "불러오는 중…"; return; }
  if (kind === "login") {
    title.textContent = "근태카드";
    msg.innerHTML = "출근·퇴근과 잔업을 기록하려면 로그인하세요.<br>한 번 로그인하면 로그아웃할 때까지 유지됩니다.";
    g.hidden = false;
    const iab = inAppBrowser();
    if (iab) {
      ia.hidden = false;
      ia.innerHTML = iab === "kakao"
        ? "<b>카카오톡 안에서는 Google 로그인이 막혀 있습니다.</b><br>아래 버튼으로 기본 브라우저에서 여세요. (아이폰은 오른쪽 아래 ⋯ → '다른 브라우저로 열기')"
        : "<b>앱 안의 브라우저에서는 Google 로그인이 안 될 수 있습니다.</b><br>메뉴에서 'Chrome/Safari로 열기'를 눌러주세요.";
      if (iab === "kakao") {
        const b = document.createElement("button"); b.className = "ghost"; b.textContent = "기본 브라우저로 열기";
        b.onclick = () => { location.href = "kakaotalk://web/openExternal?url=" + encodeURIComponent(location.href); };
        ia.append(b);
      }
    }
    foot.textContent = "회사에서 승인한 계정만 기록을 볼 수 있습니다.";
    return;
  }
  if (kind === "pending") {
    const req = S.myRequest;
    mail.hidden = false; lo.hidden = false; nf.hidden = false;
    if (req) {
      title.textContent = "승인 대기 중";
      msg.textContent = `'${req.name}' 이름으로 승인 요청을 보냈습니다. 관리자가 승인하면 바로 사용할 수 있습니다.`;
      $("#gate-name-input").value = req.name || "";
      $("#btn-request").textContent = "이름 고쳐서 다시 보내기";
    } else {
      title.textContent = "이름 입력";
      msg.textContent = "달력과 팀 현황에 표시될 본인 이름을 입력하고 승인 요청을 보내세요.";
      $("#btn-request").textContent = "승인 요청 보내기";
    }
    return;
  }
  if (kind === "setup") {
    title.textContent = "처음 설정";
    msg.textContent = "아직 관리자가 없습니다. 이 계정을 관리자로 등록하면 다른 사람의 가입을 승인할 수 있습니다.";
    mail.hidden = false; setup.hidden = false; lo.hidden = false;
    return;
  }
  title.textContent = "접속 오류";
  msg.textContent = `데이터에 접근하지 못했습니다 (${code || "unknown"}). firestore.rules 가 배포됐는지 확인하세요.`;
  lo.hidden = false;
}

// ---------------- render ----------------
function render() {
  if ($("#app").hidden) return;
  renderHeader(); renderPunch(); renderCalendar(); renderTeam();
  fitCalendar();
}
// 휴대폰 '내 근태': 페이지가 위아래로 스크롤되지 않게 달력을 남은 높이에 딱 맞추고,
// 기록이 많아 칸이 넘치면 달력 안 이름·시간 글자를 조금씩 줄여 맞춤 (팀 현황·PC는 그대로)
function fitCalendar() {
  const root = document.documentElement, cal = $("#view-me .cal");
  const phone = matchMedia("(max-width:600px)").matches;
  const on = S.tab === "me" && !$("#app").hidden && !$("#view-me").hidden; // PC도 스크롤 없이 맞춤
  root.classList.toggle("fitcal", on);
  root.style.setProperty("--pcz", 1);
  if (!on) { cal.style.height = ""; return; }
  window.scrollTo(0, 0);
  // 휴대폰: 하단 카드가 화면 아래 고정 → 카드와 거의 닿게 2px 간격
  // PC: 달력 아래에 카드가 이어짐 → 사이 간격(10px)과 아래 여백(10px)을 빼고 맞춤
  // 넓은 PC(1200px 이상)는 출근·퇴근 카드가 달력 오른쪽 → 달력이 화면 높이를 다 씀
  const side = matchMedia("(min-width:1200px)").matches;
  const avail = side ? window.innerHeight - cal.getBoundingClientRect().top - 12
    : window.innerHeight - $("#punch").offsetHeight - cal.getBoundingClientRect().top - (phone ? 2 : 20);
  cal.style.height = Math.max(220, Math.floor(avail)) + "px";
  const grid = $("#days"), days = $$("#days .day:not(.blank)");
  const over = () => grid.scrollHeight > grid.clientHeight + 1 || days.some((d) => d.scrollHeight > d.clientHeight + 1);
  for (let z = 1; over() && z > 0.6; ) { z = Math.round((z - 0.05) * 100) / 100; root.style.setProperty("--pcz", z); }
  // PC에서 창이 너무 낮아 60%로 줄여도 안 들어가면 내용이 가려지지 않게 맞춤을 풀고 스크롤 허용
  if (!phone && over()) { root.classList.remove("fitcal"); root.style.setProperty("--pcz", 1); cal.style.height = ""; }
}
addEventListener("resize", () => fitCalendar());
function renderHeader() {
  $("#tab-me").setAttribute("aria-selected", S.tab === "me");
  $("#tab-team").setAttribute("aria-selected", S.tab === "team");
  $("#view-me").hidden = S.tab !== "me"; $("#view-team").hidden = S.tab !== "team";
  const b = $("#banner");
  if (S.mode === "demo") {
    b.hidden = false;
    b.innerHTML = "<b>데모 모드</b> · 예시 데이터로 동작을 보여줍니다. 기록은 이 브라우저에만 저장됩니다. ";
    const r = document.createElement("button"); r.className = "linkbtn"; r.textContent = "예시 초기화"; r.onclick = () => store.reset(); b.append(r);
  } else if (S.stale) { b.hidden = false; b.textContent = "오프라인 상태입니다. 기록은 저장해 두었다가 연결되면 자동으로 올라갑니다."; }
  else b.hidden = true;
  const who = $("#whoami"); who.innerHTML = "";
  who.append(el("b", null, nameOf(S.myId)), S.isAdmin ? " ✎" : ""); // 이름은 관리자만 변경
  const badge = $("#req-badge");
  badge.hidden = !(S.isAdmin && S.requests.length); badge.textContent = S.requests.length;
}

function renderPunch() {
  const now = new Date(), k = dkey(now), uid = S.viewUid, mine = uid === S.myId;
  $("#punch").hidden = !mine;
  const v = $("#viewing");
  if (!mine && uid) {
    v.hidden = false; v.innerHTML = "";
    const s = document.createElement("span"); s.textContent = `${nameOf(uid)}님의 근태를 보고 있습니다${canWrite(uid) ? " (관리자 수정 가능)" : ""}`;
    const bk = document.createElement("button"); bk.className = "ghost"; bk.textContent = "내 근태로";
    bk.onclick = () => { S.viewUid = S.myId; render(); };
    v.append(s, bk);
  } else v.hidden = true;
  if (!mine) return;

  $("#today-label").textContent = `${now.getMonth() + 1}월 ${now.getDate()}일 (${DOW[now.getDay()]})${HOLIDAYS[k] ? " · " + HOLIDAYS[k] : ""}`;
  // 시계 오른쪽: 오늘 연차·반차·잔업불가인 사람 (나 포함, 달력과 같은 순서·색)
  {
    const box = $("#today-off"); box.innerHTML = "";
    const colors = personColors(), phone = matchMedia("(max-width:600px)").matches;
    personOrder().forEach((pu) => {
      const pe = S.docs[pu].days[k]; if (!pe) return;
      const label = pe.type === "leave" ? "연차" : pe.type === "am" ? (phone ? "오전" : "오전반차") : pe.type === "pm" ? (phone ? "오후" : "오후반차") : flagLabel(pe);
      if (!label) return;
      const c = el("span", "to" + (label === flagLabel(pe) ? " no" : ""));
      c.style.setProperty("--pc", `var(--p${colors[pu]})`);
      c.append(el("span", "nm", phone ? shortName(nameOf(pu)) : nameOf(pu)), el("b", null, label));
      box.append(c);
    });
  }
  const e = docOf(uid).days[k] || {};
  const std = stdOf(uid);
  const fullLeave = e.type === "leave";
  const hwToday = e.type === "holiday" || (!e.type && isOffDay(k)); // 주말·공휴일은 자동 특근
  $$("#leave-row button[data-type]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.type === "holiday" ? hwToday : e.type === b.dataset.type));
  const nob = $("#leave-row button[data-flag=noOT]"); nob.setAttribute("aria-pressed", !!e.noOT && !hwToday); nob.disabled = e.type === "leave" || hwToday;
  const nhb = $("#leave-row button[data-flag=noHW]"); nhb.setAttribute("aria-pressed", !!e.noHW); nhb.disabled = e.type === "leave";

  const bi = $("#btn-in"), bo = $("#btn-out");
  const setBtn = (b, cls, lbl, sub) => { b.className = "pbtn " + cls; b.querySelector(".lbl").textContent = lbl; b.querySelector(".sub").textContent = sub; };
  if (fullLeave) { setBtn(bi, "done", "연차", "오늘은 연차입니다"); setBtn(bo, "done", "—", "기록 없음"); }
  else {
    const hw = e.type === "holiday" || (!e.type && isOffDay(k));
    // 출근은 자동 처리 (버튼 비활성)
    if (hw) setBtn(bi, "done", "특근", `${HOLIDAYS[k] || (isOffDay(k) ? "주말" : "평일")} · 퇴근을 누르면 자동 기록`);
    else if (e.out) setBtn(bi, "done", `출근 ${autoIn(e, std)}`, e.type === "am" ? "오전반차 · 퇴근 때 기록됨" : "퇴근 때 기록됨");
    else setBtn(bi, "done", "출근", `퇴근을 누르면 ${autoIn(e, std)} 출근으로 기록`);
    const salHw = hw && !!docOf(uid).salary; // 연봉직 특근은 시간만 올림
    if (e.out) setBtn(bo, "done", e.out, hw ? `특근 ${fmtH(e.hw || 0)}시간 · 수정은 달력에서` : `잔업 ${fmtH(e.ot || 0)}시간 · 수정은 달력에서`);
    else if (salHw && e.type === "holiday" && e.hw > 0) setBtn(bo, "done", `${fmtH(e.hw)}시간`, "특근 · 수정은 달력에서");
    else setBtn(bo, "out", "퇴근", salHw ? "특근 시간 입력" : "자동계산 입력");
  }
  bi.disabled = true;
  // 연봉직: 출근 버튼 대신 이번 달 주차별 40h·52h 초과 시간과 월 40h 초과 합계
  const wb = $("#weekbox"), salaried = !!docOf(uid).salary;
  bi.hidden = salaried; wb.hidden = !salaried;
  if (salaried) {
    wb.innerHTML = "";
    // 달력에서 보고 있는 달의 주간표 (달을 넘기면 그 달 계산이 보임)
    const vm = S.month, weeks = weekStats(uid, vm.getFullYear(), vm.getMonth());
    // 그 칸에 초과 시간이 하나라도 있으면 제목 글자(40h 초과 / 52h 초과)가 진한 빨강으로 깜빡임. 칸 안의 시간 숫자는 깜빡이지 않음
    const any40 = weeks.some((w) => w.o40 > 0), any52 = weeks.some((w) => w.o52 > 0);
    wb.append(el("span", "wh", `${vm.getMonth() + 1}월 주간`), el("span", "wh r" + (any40 ? " over" : ""), "40h 초과"), el("span", "wh r" + (any52 ? " over" : ""), "52h 초과"));
    weeks.forEach((w, i) => {
      const dash = w.future || w.none; // 아직 시작하지 않았거나 기록이 시작되기 전의 주는 0h가 아니라 —
      const wk = el("span", "wk", `${i + 1}주`); wk.title = w.range; wk.append(el("small", null, dash ? "—" : `${fmtH(w.h)}h`));
      wb.append(wk, el("b", dash || !w.o40 ? "z" : null, dash ? "—" : `${fmtH(w.o40)}h`), el("b", dash || !w.o52 ? "z" : "x", dash ? "—" : `${fmtH(w.o52)}h`));
    });
    const totH = weeks.reduce((a, w) => a + w.o40, 0);
    // 월 합계가 40시간을 넘으면 진한 빨강으로 깜빡임 (정확히 40시간은 해당 없음)
    const tot = el("div", "wt"); tot.append(el("span", null, "월 40h 초과 합계"), el("b", totH > 40 ? "over" : null, `${fmtH(totH)}h`));
    wb.append(tot);
  }
  bo.disabled = fullLeave;

  const row = $("#stamp-row"); row.innerHTML = "";
  const t = document.createElement("span"); t.textContent = `정규 ${std.start}~${std.end} · 점심 ${LUNCH[0]}~${LUNCH[1]} · 잔업 ${std.otStart}부터`; row.append(t);
  const set = document.createElement("button"); set.textContent = "내 설정"; set.onclick = openSettings; row.append(set);
}

// 사람별 색 6가지 (index.html의 --p0~--p5), 표시 순서대로 하나씩
const PERSON_COLORS = 6; // 6명까지 서로 다른 색 (7명째부터는 색이 겹침)
// 사람 표시 순서 (달력 칸·범례·오늘 휴가 목록·팀 현황 공통). 목록에 없는 사람은 뒤에 가나다순
const PERSON_ORDER = ["서정일", "변준령", "주대환", "윤민철", "이재민"];
function personOrder() {
  const rank = (u) => { const i = PERSON_ORDER.indexOf(nameOf(u)); return i < 0 ? PERSON_ORDER.length : i; };
  return Object.keys(S.docs).sort((a, b) => rank(a) - rank(b) || nameOf(a).localeCompare(nameOf(b), "ko"));
}
// 색은 표시 순서대로: 서정일 파랑, 변준령 노랑, 주대환 초록, 윤민철 보라, 이재민 주황, 6번째 회색
function personColors() {
  const map = {};
  personOrder().forEach((uid, i) => { map[uid] = i % PERSON_COLORS; });
  return map;
}
// 휴대폰용 짧은 이름: 한글 3~4자는 성을 뺀 이름(김상주→상주), 띄어쓰기가 있으면 첫 단어
function shortName(n) {
  n = String(n || "").trim();
  if (/s/.test(n)) n = n.split(/s+/)[0];
  if (/^[가-힣]{3,4}$/.test(n)) return n.slice(1);
  return n.slice(0, 3);
}
// ---- 연봉직 주간 근무시간 ----
// 하루 근무시간: 근무 8h(반차 4h) + 잔업, 특근일은 특근 시간, 연차 0. 퇴근 안 찍은 지난 평일은 effDay로 8h.
// 하루 근무시간: 연차 8h, 반차는 반은 휴가로 인정해 8h + 잔업, 근무 8h + 잔업, 토·일·공휴일은 특근 시간만.
// 퇴근 안 찍은 지난 평일은 effDay로 정규 근무(8h), 지난 반차도 8h. 오늘은 퇴근을 찍어야 포함.
function dayHours(e, k) {
  if (!e || k > dkey(new Date())) return 0; // 아직 오지 않은 날은 미리 정해 둔 연차·반차·특근이 있어도 근무시간에 넣지 않음
  if (e.type === "leave") return 8;
  if (e.type === "holiday") return e.hw || 0;
  if (e.type === "am" || e.type === "pm") return e.out ? 8 + (e.ot || 0) : k < dkey(new Date()) ? 8 : 0;
  return e.out ? 8 + (e.ot || 0) : 0;
}
// 그 달의 주(월~일)마다 합계·40h 초과·52h 초과. 달에 걸친 주는 한 달에만 넣음: 그 주의 목요일이 있는 달(7일 중 4일 이상이 든 달)에 속함. 그 달 첫 주가 1주차.
function weekStats(uid, y, m) {
  const last = new Date(y, m + 1, 0), weeks = [];
  const dd = docOf(uid).days, rec = Object.keys(dd).filter((k) => dd[k]), firstKey = rec.length ? rec.reduce((a, b) => (a < b ? a : b)) : null;
  const first = new Date(y, m, 1);
  for (let ws = new Date(y, m, 1 - ((first.getDay() + 6) % 7)); ws <= last; ws = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + 7)) {
    if (new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + 3).getMonth() !== m) continue; // 목요일이 다른 달이면 그 달 주
    let h = 0;
    for (let i = 0; i < 7; i++) { const k = dkey(new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + i)); h += dayHours(effDay(uid, k, docOf(uid).days[k]), k); }
    const we = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + 6);
    weeks.push({ h, o40: Math.max(0, h - 40), o52: Math.max(0, h - 52), future: dkey(ws) > dkey(new Date()), none: !firstKey || dkey(we) < firstKey, range: `${ws.getMonth() + 1}/${ws.getDate()}~${we.getMonth() + 1}/${we.getDate()}` });
  }
  return weeks;
}
// 잔업불가·특근불가 표시 글자 (둘 다면 "잔특불가"). 특근일에는 잔업불가를 보이지 않음
function flagLabel(e) {
  if (!e) return null;
  const a = e.noOT && e.type !== "holiday", b = !!e.noHW;
  return a && b ? "잔특불가" : a ? "잔업불가" : b ? "특근불가" : null;
}
// 그날 표시할 내용: 잔업 / 특근 / 휴가
function dayMark(e) {
  if (!e) return null;
  if (e.type === "holiday" && (e.hw > 0 || e.out)) return { cls: "hw", text: `특${fmtH(e.hw || 0)}h` };
  if (e.ot > 0) return { cls: "ot", text: `${fmtH(e.ot)}h` };
  if (isLeave(e.type)) return { cls: "lv", text: e.type === "leave" ? "연차" : e.type === "am" ? "오전" : "오후" };
  const fl = flagLabel(e); if (fl) return { cls: "no", text: fl };
  // 특근으로 정해 두고 아직 퇴근을 안 찍은 날 = 예정 특근(예특). 특근불가가 켜진 날은 위에서 특근불가로 표시
  // 퇴근을 찍으면 실제 특근 시간으로 바뀜
  if (e.type === "holiday") return { cls: "hw", text: "예특" };
  return null;
}

function renderCalendar() {
  const uid = S.viewUid, doc = docOf(uid);
  const y = S.month.getFullYear(), m = S.month.getMonth();
  $("#month-title").textContent = `${y}년 ${m + 1}월`;
  $$(".dows").forEach((dows) => {
    if (dows.childElementCount) return;
    DOW.forEach((d, i) => { const x = document.createElement("div"); x.className = "dow" + (i === 0 ? " sun" : i === 6 ? " sat" : ""); x.textContent = d; dows.append(x); });
  });
  const grid = $("#days"); grid.innerHTML = "";
  const first = new Date(y, m, 1).getDay(), last = new Date(y, m + 1, 0).getDate();
  const todayK = dkey(new Date());
  const people = personOrder(), colors = personColors();
  for (let i = 0; i < first; i++) { const b = document.createElement("div"); b.className = "day blank"; grid.append(b); }
  let workDays = 0, otSum = 0, leaveDays = 0, hwSum = 0;
  const add = (cell, cls, text) => { const s = document.createElement("span"); s.className = cls; s.textContent = text; cell.append(s); return s; };
  for (let d = 1; d <= last; d++) {
    const dt = new Date(y, m, d), k = dkey(dt), w = dt.getDay(), e = doc.days[k];
    const cell = document.createElement("button");
    cell.className = "day" + (w === 0 ? " sun" : w === 6 ? " sat" : "") + (HOLIDAYS[k] ? " hol" : "") + (k === todayK ? " today" : "");
    cell.setAttribute("aria-label", `${m + 1}월 ${d}일`);
    add(cell, "d", d);
    if (HOLIDAYS[k]) add(cell, "hn", HOLIDAYS[k]);
    // 월 합계 (보고 있는 사람 기준)
    const ee = effDay(uid, k, e);
    if (ee) {
      if (isLeave(ee.type)) leaveDays += LEAVE_DAYS[ee.type];
      if (ee.ot) otSum += ee.ot;
      if (ee.type === "holiday") hwSum += ee.hw || 0;
      if (worked(ee)) workDays++;
    }
    // 모든 사람: 같은 순서·같은 색으로 "이름 잔업시간"
    people.forEach((pu) => {
      const mk = dayMark(S.docs[pu].days[k]); if (!mk) return;
      const r = document.createElement("span");
      r.className = `pc ${mk.cls}${pu === uid ? " me" : ""}`;
      r.style.setProperty("--pc", `var(--p${colors[pu]})`);
      r.append(el("span", "nm nm-full", nameOf(pu)), el("span", "nm nm-short", shortName(nameOf(pu))), el("b", null, mk.text));
      cell.append(r);
    });
    cell.onclick = () => openDay(uid, k);
    grid.append(cell);
  }
  // 범례: 사람별 색 + 표기 설명
  const lg = $("#legend"); lg.innerHTML = "";
  people.forEach((pu) => { const s = el("span", "lg-p", nameOf(pu)); s.style.setProperty("--pc", `var(--p${colors[pu]})`); lg.append(s); });
  lg.append(el("span", "lg-k", "숫자=잔업 · 특=특근"));
  const sum = $("#sum"); sum.innerHTML = "";
  [["근무", workDays + "일", ""], ["잔특", fmtH(otSum + hwSum) + "h", "t"], ["잔업", fmtH(otSum) + "h", "o"], ["특근", fmtH(hwSum) + "h", "h"], ["연차", fmtH(leaveDays) + "일", ""]]
    .forEach(([l, v, c]) => {
      const d = document.createElement("div"); d.className = c;
      const s = document.createElement("small"); s.textContent = l; const st = document.createElement("strong"); st.textContent = v;
      d.append(s, st); sum.append(d);
    });
}

function renderTeam() {
  const tb = $("#team-body"); tb.innerHTML = "";
  const k = dkey(new Date());
  $("#team-title").textContent = `팀 현황 · ${S.month.getMonth() + 1}월`;
  $("#admin-row").hidden = !S.isAdmin;
  $("#btn-members").textContent = S.requests.length ? `멤버 관리 (승인 대기 ${S.requests.length})` : "멤버 관리";
  const list = personOrder();
  if (!list.length) {
    const tr = document.createElement("tr"); const td = document.createElement("td"); td.colSpan = 9; td.className = "empty";
    td.textContent = "아직 기록한 사람이 없습니다. 멤버를 승인하고 퇴근을 눌러달라고 하세요."; tr.append(td); tb.append(tr); return;
  }
  list.forEach((uid) => {
    const doc = docOf(uid), e = doc.days[k] || {};
    let otM = 0, hwM = 0, wd = 0;
    const yy = S.month.getFullYear(), mm = S.month.getMonth(), lastD = new Date(yy, mm + 1, 0).getDate();
    for (let d = 1; d <= lastD; d++) {
      const dk = dkey(new Date(yy, mm, d)), v = effDay(uid, dk, doc.days[dk]); if (!v) continue;
      otM += v.ot || 0; hwM += v.hw || 0; if (worked(v)) wd++;
    }
    // 출근은 퇴근을 누를 때 함께 기록됨: 퇴근 전에는 "미기록" (날이 바뀌었다고 근무중으로 보지 않음)
    const off = isOffDay(k);
    let st = off ? ["none", "휴무"] : ["none", "미기록"];
    if (e.type === "leave") st = ["lv", "연차"];
    else if (worked(e)) st = ["left", "퇴근"];
    else if (isLeave(e.type)) st = ["lv", TYPES[e.type]];
    else if (flagLabel(e)) st = ["none", flagLabel(e)];
    else if (e.type === "holiday") st = ["working", "특근중"];
    const tr = document.createElement("tr"); tr.className = "click";
    const todayExtra = worked(e) ? (e.type === "holiday" ? `특 ${fmtH(e.hw || 0)}h` : fmtH(e.ot || 0) + "h") : "—";
    const inT = e.type === "leave" || !e.out ? "—" : e.in || autoIn(e, stdOf(uid));
    const cells = [nameOf(uid) + (uid === S.myId ? " (나)" : ""), null, inT, e.out || "—", todayExtra, fmtH(otM) + "h", fmtH(hwM) + "h", wd + "일"];
    cells.forEach((c, i) => {
      const td = document.createElement("td");
      if (i === 1) { const s = document.createElement("span"); s.className = "status " + st[0]; s.textContent = st[1]; td.append(s); }
      else td.textContent = c;
      if (i >= 2) td.className = "num";
      td.dataset.label = TEAM_COLS[i]; // 휴대폰 카드 보기에서 칸 이름으로 표시
      tr.append(td);
    });
    tr.onclick = () => { S.viewUid = uid; S.tab = "me"; render(); window.scrollTo({ top: 0 }); };
    tb.append(tr);
  });
}

// ---------------- sheets ----------------
const TEAM_COLS = ["이름", "오늘", "출근", "퇴근", "오늘 잔업", "월 잔업", "월 특근", "근무일"];
function closeSheet() { $("#sheet-root").innerHTML = ""; }
let sheetLocked = false;
function sheet(build, locked = false) {
  const root = $("#sheet-root"); root.innerHTML = "";
  sheetLocked = locked;
  const scrim = document.createElement("div"); scrim.className = "scrim";
  const sh = document.createElement("div"); sh.className = "sheet"; sh.setAttribute("role", "dialog"); sh.setAttribute("aria-modal", "true");
  scrim.onclick = (ev) => { if (ev.target === scrim && !sheetLocked) closeSheet(); };
  scrim.append(sh); root.append(scrim); build(sh);
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !sheetLocked) closeSheet(); });

// 표시 이름 입력 (required = 처음 한 번 꼭 입력)
// 이름 입력/변경: 처음 한 번(required)은 본인이, 이후 변경은 관리자만 (uid로 다른 사람도)
function openName(required, uid = S.myId) {
  const doc = docOf(uid);
  sheet((sh) => {
    sh.append(el("h3", null, required ? "표시할 이름을 입력하세요" : uid === S.myId ? "이름 바꾸기" : `이름 바꾸기 · ${doc.email || nameOf(uid)}`),
      el("p", "hint", "달력과 팀 현황에서 다른 사람에게 이 이름으로 보입니다."));
    const f = field("nm-input", "이름", "text", doc.nick || "", { placeholder: "예: 김상주", maxlength: "20", autocomplete: "name" });
    sh.append(f);
    const act = el("div", "sheet-actions");
    if (!required) act.append(btn("ghost", "취소", closeSheet));
    act.append(btn("primary green", "저장", () => {
      const v = $("#nm-input").value.trim();
      if (!v) { toast("이름을 입력하세요"); $("#nm-input").focus(); return; }
      saveProfile(uid, { nick: v }); sheetLocked = false; closeSheet(); toast(`'${v}'(으)로 표시됩니다`);
      if (uid !== S.myId && $("#sheet-root").childElementCount === 0 && S.isAdmin) setTimeout(openMembers, 50);
    }));
    sh.append(act);
    setTimeout(() => { const i = $("#nm-input"); if (i) i.focus(); }, 50);
    $("#nm-input").addEventListener("keydown", (e) => { if (e.key === "Enter") act.lastChild.click(); });
  }, required);
}
function el(tag, cls, text) { const x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; }
function btn(cls, text, onclick) { const b = el("button", cls, text); b.type = "button"; b.onclick = onclick; return b; }
function field(id, label, type, value, attrs = {}) {
  const f = el("div", "field"); const l = el("label", null, label); l.htmlFor = id;
  const i = document.createElement("input"); i.id = id; i.type = type; i.value = value || "";
  Object.entries(attrs).forEach(([k, v]) => { if (v === true) i.setAttribute(k, ""); else if (v !== false) i.setAttribute(k, v); });
  f.append(l, i); return f;
}

function otPicker(container, init, onChange, disabled, label = "잔업 시간", chipsList = OT_CHIPS, unit = 0.5) {
  let val = init || 0;
  const chips = el("div", "chips"), step = el("div", "stepper"), out = el("output");
  // unit(0.5=30분, 1=1시간) 눈금에 맞춰 줄이고 늘림 (6.5h에서 +를 누르면 7h)
  const minus = btn(null, "−", () => { val = Math.max(0, (Math.ceil(val / unit) - 1) * unit); sync(); }); minus.setAttribute("aria-label", unit === 1 ? "1시간 줄이기" : "30분 줄이기");
  const plus = btn(null, "+", () => { val = Math.min(16, (Math.floor(val / unit) + 1) * unit); sync(); }); plus.setAttribute("aria-label", unit === 1 ? "1시간 늘리기" : "30분 늘리기");
  step.append(minus, out, plus);
  const sync = () => { out.textContent = fmtH(val) + "시간"; chips.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", Number(b.dataset.v) === val)); onChange(val); };
  chipsList.forEach((v) => { const b = btn(null, v === 0 ? "없음" : fmtH(v) + "h", () => { val = v; sync(); }); b.dataset.v = v; chips.append(b); });
  container.classList.add("otpick");
  container.append(el("div", "flabel", label), chips, step);
  if (disabled) container.querySelectorAll("button").forEach((b) => (b.disabled = true));
  sync();
  return { set(v) { val = v; sync(); } };
}

// 퇴근 버튼: 누르는 시각 기준으로 잔업·특근을 계산해 바로 기록 (수정은 달력에서 날짜를 눌러서)
// 연봉직 특근: 출근 08:00 기준 자동 계산 대신 일한 시간을 1시간 단위로 올림
function openHwHours(uid, k, cur) {
  let val = cur.hw || 0;
  sheet((sh) => {
    sh.append(el("h3", null, `특근 시간 · ${HOLIDAYS[k] || (isOffDay(k) ? "주말" : "평일")}`),
      el("p", "hint", "일한 시간을 1시간 단위로 올려 주세요. 출근·퇴근 시각은 기록하지 않습니다."));
    const box = el("div", "field"); otPicker(box, val, (v) => { val = v; }, false, "특근 시간", SAL_HW_CHIPS, 1); sh.append(box);
    const act = el("div", "sheet-actions");
    act.append(btn("ghost", "취소", closeSheet), btn("primary", "저장", () => {
      if (!val) { toast("특근 시간을 1시간 이상 골라 주세요"); return; }
      const base = { ...cur, type: "holiday", hw: val }; delete base.in; delete base.out; delete base.ot;
      saveDay(uid, k, clean(base)); closeSheet(); toast(`특근 ${fmtH(val)}시간 기록됨`);
    }));
    sh.append(act);
  });
}
function openCheckout() {
  const uid = S.myId, k = dkey(new Date()), std = stdOf(uid), out = hm(new Date());
  const cur = docOf(uid).days[k] || {};
  if (docOf(uid).salary && (cur.type || (isOffDay(k) ? "holiday" : "work")) === "holiday") { openHwHours(uid, k, cur); return; }
  // 출근은 자동: 정규 출근 시각(오전반차는 13:00), 주말·공휴일은 특근
  const e = { ...cur, type: cur.type || (isOffDay(k) ? "holiday" : "work"), in: autoIn(cur, std) };
  const hwDay = e.type === "holiday";
  const base = { ...e, out };
  let val;
  if (hwDay) { val = holidayHours(e.in, out, std); base.hw = val; delete base.ot; }
  else { val = e.type === "pm" || e.noOT ? 0 : suggestOT(out, std); base.ot = val; delete base.hw; }
  saveDay(uid, k, clean(base));
  toast(`퇴근 ${out} · ${hwDay ? "특근" : "잔업"} ${fmtH(val)}시간 기록됨`);
}

function openDay(uid, k) {
  // 퇴근 안 찍은 지난 평일은 정규 근무 시각(08:00~17:00)으로 채워서 보여줌
  const e = effDay(uid, k, docOf(uid).days[k]) || {}, std = stdOf(uid);
  const editable = canWrite(uid);
  const [y, mo, d] = k.split("-").map(Number); const w = new Date(y, mo - 1, d).getDay();
  let type = e.type || (isOffDay(k) ? "holiday" : "work"), ot = e.ot || 0, hw = e.hw || 0, noOT = !!e.noOT, noHW = !!e.noHW;
  let typeChosen = !!e.type; // 주말 기본값 '특근'을 고르지 않았으면 예특으로 저장하지 않음
  sheet((sh) => {
    sh.append(el("h3", null, `${mo}월 ${d}일 (${DOW[w]})${HOLIDAYS[k] ? " · " + HOLIDAYS[k] : ""}`),
      el("p", "hint", `${nameOf(uid)}${editable ? "" : " · 보기 전용"}`));
    const tl = el("div", "field"); tl.append(el("div", "flabel", "구분"));
    const tc = el("div", "chips types");
    // 출장은 쓰지 않아 선택지에서 뺌 (예전에 출장으로 저장된 날은 그대로 보이도록 그때만 표시)
    Object.entries(TYPES).filter(([v]) => v !== "trip" || type === "trip").forEach(([v, l]) => {
      const b = btn(null, l, () => { type = v; typeChosen = true; tc.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b)); times.hidden = type === "leave"; syncKind(); });
      b.setAttribute("aria-pressed", v === type); b.disabled = !editable; tc.append(b);
    });
    tl.append(tc); sh.append(tl);
    // 잔업불가: 켜면 잔업 0 (특근·연차에는 해당 없음)
    const nl = el("div", "chips");
    const nb = btn("noot", "잔업불가", () => { noOT = !noOT; nb.setAttribute("aria-pressed", noOT); syncKind(); if (!noOT) recalc(); else otPick.set(0); });
    nb.setAttribute("aria-pressed", noOT); nb.disabled = !editable; nl.append(nb);
    // 특근불가: 표시만 (계산에는 영향 없음). 주말 등 미리 표시할 수 있음
    const hb = btn("noot", "특근불가", () => { noHW = !noHW; hb.setAttribute("aria-pressed", noHW); });
    hb.setAttribute("aria-pressed", noHW); hb.disabled = !editable; nl.append(hb); sh.append(nl);
    const times = el("div", "field"); times.style.gap = "14px";
    const sal = !!docOf(uid).salary; // 연봉직: 특근은 출근·퇴근 시각 대신 시간을 1시간 단위로
    const two = el("div", "two");
    two.append(field("dy-in", "출근", "time", e.in, { disabled: !editable }), field("dy-out", "퇴근", "time", e.out, { disabled: !editable }));
    times.append(two);
    // 잔업 / 특근 선택기 (구분에 따라 하나만 보임)
    const otBox = el("div", "field"); const otPick = otPicker(otBox, ot, (v) => { ot = v; }, !editable);
    const hwBox = el("div", "field"); const hwPick = otPicker(hwBox, hw, (v) => { hw = v; }, !editable, "특근 시간", sal ? SAL_HW_CHIPS : HW_CHIPS, sal ? 1 : 0.5);
    // 잔업·특근을 직접 고른 경우에만 저장 때 자동 계산으로 덮어쓰지 않음
    let touched = false;
    [otBox, hwBox].forEach((b) => b.addEventListener("click", (ev) => { if (ev.target.closest("button")) touched = true; }));
    times.append(otBox, hwBox); times.hidden = type === "leave"; sh.append(times);
    const syncKind = () => { two.hidden = sal && type === "holiday"; nl.hidden = type === "leave"; nb.hidden = type === "holiday"; otBox.hidden = type === "holiday" || noOT; hwBox.hidden = type !== "holiday"; };
    syncKind();
    const recalc = () => {
      const i = two.querySelector("#dy-in").value, o = two.querySelector("#dy-out").value;
      touched = false;
      if (type === "holiday") hwPick.set(holidayHours(i, o, std)); else if (o) otPick.set(type === "pm" ? 0 : suggestOT(o, std));
    };
    // 아이폰은 시간 선택 중 input, 닫을 때 change를 보내므로 둘 다 받음
    two.querySelectorAll("input").forEach((x) => { x.addEventListener("change", recalc); x.addEventListener("input", recalc); });
    sh.append(field("dy-note", "메모", "text", e.note, { disabled: !editable }));

    const act = el("div", "sheet-actions");
    if (editable && docOf(uid).days[k]) {
      let armed = false;
      const del = btn("danger", "기록 삭제", () => { if (!armed) { armed = true; del.textContent = "한 번 더 누르면 삭제"; return; } saveDay(uid, k, null); closeSheet(); toast("삭제했습니다"); });
      act.append(del);
    }
    act.append(btn("ghost", editable ? "취소" : "닫기", closeSheet));
    if (editable) act.append(btn("primary green", "저장", () => {
      const note = $("#dy-note").value.trim();
      let out = $("#dy-out").value;
      let inT = $("#dy-in").value;
      // 자동으로 채운 17:00을 그대로 두고 잔업만 골랐으면 퇴근은 잔업에 맞춰 다시 계산
      if (e.auto && out === e.out && touched) out = "";
      // 퇴근 시각 없이 잔업만 고른 경우: 퇴근 = 잔업 시작(17:30) + 잔업 시간 (예: 2h → 19:30). 전에는 잔업이 0으로 지워져 달력에 안 나왔음
      if (!out && touched && !noOT && type !== "leave" && type !== "holiday" && ot > 0) {
        const m = toMin(std.otStart || DEFAULT_STD.otStart) + Math.round(ot * 60);
        out = `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
      }
      // 퇴근을 못 찍은 날 나중에 퇴근 시각만 넣어도: 출근은 정규 출근 시각(오전반차 13:00), 잔업은 퇴근 시각으로 계산
      if (out && !inT && type !== "holiday") inT = autoIn({ type }, std);
      if (out && !touched && out !== (e.out || "")) {
        if (type === "holiday") hw = holidayHours(inT, out, std);
        else ot = type === "pm" ? 0 : suggestOT(out, std);
      }
      const entry = type === "leave" ? clean({ type, note })
        : type === "holiday" && !typeChosen && !out && !inT && !(touched && hw > 0) ? clean({ note, noHW: noHW || null }) // 특근불가만 켠 주말 등: 구분 없이 표시만
        : type === "holiday" && sal ? clean({ type, ...(touched ? {} : { in: inT, out }), hw, note, noHW: noHW || null }) // 연봉직 특근: 시간만 저장 (시간을 바꿨으면 예전 출퇴근 시각은 지움)
        : type === "holiday" ? clean({ type, in: inT, out, hw: out || touched ? hw : 0, note, noHW: noHW || null })
        : clean({ type, in: inT, out, ot: out && !noOT ? ot : 0, note, noOT: noOT || null, noHW: noHW || null });
      saveDay(uid, k, Object.keys(entry).length ? entry : null); closeSheet(); toast("저장했습니다"); // 남길 내용이 없으면 기록을 만들지 않음
    }));
    sh.append(act);

    // 같은 날 다른 사람 기록 (보기 전용)
    const rows = Object.keys(S.docs).filter((ou) => ou !== uid && S.docs[ou].days[k]);
    if (rows.length) {
      sh.append(el("div", "flabel", "같은 날 다른 사람"));
      const wrap = el("div", "tbl-wrap"), t = el("table", "daylist");
      const head = el("tr"); ["이름", "구분", "출근", "퇴근", "잔업"].forEach((h) => head.append(el("th", null, h)));
      t.append(head);
      rows.forEach((ou) => {
        const oe = S.docs[ou].days[k], tr = el("tr");
        [nameOf(ou), TYPES[oe.type || "work"], oe.in || "—", oe.out || "—", oe.hw ? `특 ${fmtH(oe.hw)}h` : oe.ot ? fmtH(oe.ot) + "h" : "—"].forEach((c, i) => tr.append(el("td", i >= 2 ? "num" : null, c)));
        t.append(tr);
      });
      wrap.append(t); sh.append(wrap);
    }
  });
}

// 화면 모드: 자동(기기 설정을 따라감) / 라이트 / 다크. 이 기기(브라우저)에만 저장됨
const THEME_KEY = "geuntae-theme";
const getTheme = () => { try { const t = localStorage.getItem(THEME_KEY); return t === "light" || t === "dark" ? t : "auto"; } catch (_) { return "auto"; } };
function setTheme(t) {
  const r = document.documentElement;
  if (t === "light" || t === "dark") r.setAttribute("data-theme", t); else r.removeAttribute("data-theme");
  try { if (t === "auto") localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, t); } catch (_) {}
}
function openSettings() {
  const uid = S.myId, doc = docOf(uid), std = stdOf(uid);
  sheet((sh) => {
    sh.append(el("h3", null, "내 설정"), el("p", "hint", "잔업은 잔업 시작 시각부터 퇴근까지 30분 단위로 계산합니다. 점심 12:00~13:00 고정."));
    // 화면 모드는 누르는 즉시 적용·저장 (저장 버튼 필요 없음)
    const tf = el("div", "field"); tf.append(el("div", "flabel", "화면 모드 (이 기기)"));
    const tcs = el("div", "chips types");
    [["auto", "자동"], ["light", "라이트"], ["dark", "다크"]].forEach(([v, l]) => {
      const b = btn(null, l, () => { setTheme(v); tcs.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b)); });
      b.setAttribute("aria-pressed", v === getTheme()); tcs.append(b);
    });
    tf.append(tcs); sh.append(tf);
    sh.append(field("st-nick", S.isAdmin ? "표시 이름 (달력·팀 현황에 보이는 이름)" : "표시 이름 (변경은 관리자에게 요청)", "text", doc.nick, { placeholder: "예: 김상주", maxlength: "20", disabled: !S.isAdmin }));
    const two = el("div", "two"); two.append(field("st-start", "정규 출근", "time", std.start), field("st-end", "정규 퇴근", "time", std.end)); sh.append(two);
    sh.append(field("st-ot", "잔업 시작", "time", std.otStart));
    // 근무 형태: 연봉직이면 홈 화면 출근 칸에 주차별 40h·52h 초과 시간 표시
    // 근무 형태는 관리자가 정함 (관리자 본인은 여기서, 다른 사람은 멤버 관리에서)
    let salary = !!doc.salary;
    const wf = el("div", "field"); wf.append(el("div", "flabel", S.isAdmin ? "근무 형태" : "근무 형태 (관리자가 정함)"));
    const wc = el("div", "chips types");
    [[false, "일반"], [true, "연봉직"]].forEach(([v, l]) => {
      const b = btn(null, l, () => { salary = v; wc.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b)); });
      b.setAttribute("aria-pressed", v === salary); b.disabled = !S.isAdmin; wc.append(b);
    });
    wf.append(wc); sh.append(wf);
    const imp = btn("ghost", "ERP 출퇴근 기록 붙여넣기", () => openImport(uid)); imp.style.alignSelf = "flex-start"; sh.append(imp);
    const act = el("div", "sheet-actions");
    if (S.mode === "firebase") act.append(btn("danger", "로그아웃", () => { closeSheet(); FBX.A.signOut(FBX.auth); }));
    act.append(btn("ghost", "취소", closeSheet), btn("primary green", "저장", () => {
      const nick = $("#st-nick").value.trim();
      if (S.isAdmin && !nick) { toast("표시 이름을 입력하세요"); $("#st-nick").focus(); return; }
      saveProfile(uid, { ...(S.isAdmin ? { nick, salary } : {}), std: { start: $("#st-start").value || DEFAULT_STD.start, end: $("#st-end").value || DEFAULT_STD.end, otStart: $("#st-ot").value || DEFAULT_STD.otStart } });
      closeSheet(); toast("설정을 저장했습니다");
    }));
    sh.append(act);
  });
}

// ---- ERP 붙여넣기: "2026-11-02 ... 07:40 20:32" 같은 줄을 날짜별 출근·퇴근으로 기록 ----
// 한 줄에 날짜(YYYY-MM-DD, YYYY.MM.DD, YYYY/MM/DD)가 있어야 함. 시각이 2개 이상이면 첫 시각=출근, 마지막=퇴근, 1개면 퇴근.
// "연차"·"오전반차"·"오후반차" 글자가 있으면 그 구분으로. 시각도 휴가 표시도 없는 줄(주휴·토요일 등)은 건너뜀.
function parseErp(text, uid) {
  const std = stdOf(uid), days = docOf(uid).days, rows = []; let noDate = 0;
  text.split(/\r?\n/).forEach((line) => {
    const t = line.match(/(?:^|[^0-9:])((?:[01]?\d|2[0-3]):[0-5]\d)(?![0-9])/g) || [];
    const times = t.map((x) => x.replace(/^[^0-9]/, "")).map((x) => (x.length === 4 ? "0" + x : x));
    const kw = /오전\s*반차/.test(line) ? "am" : /오후\s*반차/.test(line) ? "pm" : /연차|휴가/.test(line) ? "leave" : null;
    const dm = line.match(/(20\d\d)[-./](\d{1,2})[-./](\d{1,2})/);
    if (!dm) { if (times.length) noDate++; return; }
    if (!times.length && !kw) return;
    // 시각이 하나뿐이고 정오 전이면 출근만 찍힌 날(예: 오늘 아침) → 퇴근이 아니므로 기록하지 않음
    if (times.length === 1 && !kw && toMin(times[0]) < 12 * 60) return;
    const k = `${dm[1]}-${pad(+dm[2])}-${pad(+dm[3])}`, cur = days[k] || {};
    let entry;
    if (kw === "leave" && !times.length) entry = clean({ type: "leave", note: cur.note });
    else {
      const type = kw || (["am", "pm", "trip", "holiday", "work"].includes(cur.type) ? cur.type : isOffDay(k) ? "holiday" : "work");
      const out = times[times.length - 1], inT = times.length > 1 ? times[0] : cur.in || autoIn({ type }, std);
      entry = type === "holiday" ? clean({ type, in: inT, out, hw: holidayHours(inT, out, std), note: cur.note, noHW: cur.noHW })
        : clean({ type, in: inT, out, ot: type === "pm" || cur.noOT ? 0 : suggestOT(out, std), note: cur.note, noOT: cur.noOT, noHW: cur.noHW });
    }
    const same = JSON.stringify(clean({ ...cur })) === JSON.stringify(entry);
    rows.push({ k, entry, had: !!days[k], same });
  });
  const seen = {}; rows.forEach((r) => (seen[r.k] = r)); // 같은 날짜가 여러 번이면 마지막 줄
  return { rows: Object.values(seen).sort((a, b) => (a.k < b.k ? -1 : 1)), noDate };
}
function openImport(uid) {
  sheet((sh) => {
    sh.append(el("h3", null, "ERP 출퇴근 기록 붙여넣기"),
      el("p", "hint", `ERP에서 날짜·출근·퇴근이 있는 줄을 복사해 붙여넣으세요. 날짜별로 ${nameOf(uid)}님의 출근·퇴근이 들어가고 잔업이 자동 계산됩니다.`));
    const ta = el("textarea", "copybox"); ta.id = "imp-text";
    ta.placeholder = "2026-11-02\tTrue\t월요일\t출근\t07:40\t20:32\n2026-11-03\tTrue\t화요일\t출근\t07:45\t21:32";
    sh.append(ta);
    const info = el("p", "suggest"), wrap = el("div", "tbl-wrap");
    let parsed = { rows: [], noDate: 0 };
    const preview = () => {
      parsed = parseErp(ta.value, uid);
      wrap.innerHTML = "";
      const n = parsed.rows.filter((r) => !r.same).length;
      info.textContent = !ta.value.trim() ? "" : parsed.rows.length
        ? `${parsed.rows.length}일 읽음 · ${n}일 저장됩니다${parsed.rows.some((r) => r.had && !r.same) ? " (기존 기록은 덮어씀)" : ""}${parsed.noDate ? ` · 날짜 없는 줄 ${parsed.noDate}개 건너뜀` : ""}`
        : `읽을 수 있는 줄이 없습니다. 날짜(예: 2026-11-02)와 시각이 같은 줄에 있어야 합니다.${parsed.noDate ? ` (날짜 없는 줄 ${parsed.noDate}개)` : ""}`;
      if (!parsed.rows.length) { save.disabled = true; return; }
      const t = el("table", "daylist"), head = el("tr");
      ["날짜", "구분", "출근", "퇴근", "잔업", ""].forEach((h) => head.append(el("th", null, h))); t.append(head);
      parsed.rows.forEach((r) => {
        const [y, mo, d] = r.k.split("-").map(Number), e = r.entry, tr = el("tr");
        [`${mo}/${d} (${DOW[new Date(y, mo - 1, d).getDay()]})`, TYPES[e.type] || "근무", e.in || "—", e.out || "—",
          e.type === "holiday" ? `특 ${fmtH(e.hw || 0)}h` : e.type === "leave" ? "—" : `${fmtH(e.ot || 0)}h`,
          r.same ? "같음" : r.had ? "덮어씀" : "새로"].forEach((c, i) => tr.append(el("td", i >= 2 && i <= 4 ? "num" : null, c)));
        t.append(tr);
      });
      wrap.append(t);
      save.disabled = n === 0;
    };
    const act = el("div", "sheet-actions");
    const save = btn("primary green", "저장", () => {
      const todo = parsed.rows.filter((r) => !r.same);
      todo.forEach((r) => saveDay(uid, r.k, r.entry));
      closeSheet(); toast(`${todo.length}일 기록했습니다`);
      const f = todo[0]; if (f) { const [y, mo] = f.k.split("-").map(Number); S.month = new Date(y, mo - 1, 1); S.viewUid = uid; render(); }
    });
    save.disabled = true;
    act.append(btn("ghost", "취소", closeSheet), save);
    sh.append(info, act, wrap); // 저장 버튼을 미리보기 표 위에 두어 스크롤 없이 누를 수 있게
    ta.addEventListener("input", preview);
    setTimeout(() => ta.focus(), 50);
  });
}

function openMembers() {
  sheet((sh) => {
    sh.append(el("h3", null, "멤버 관리"), el("p", "hint", "승인된 Google 계정만 근태를 보고 기록할 수 있습니다."));
    if (S.mode === "demo") { sh.append(el("p", "suggest", "데모 모드에서는 멤버 관리가 동작하지 않습니다. Firebase를 연결하면 사용할 수 있습니다.")); sh.append(btn("ghost", "닫기", closeSheet)); return; }
    const { F, db } = FBX, accRef = F.doc(db, "config", "access");
    if (S.requests.length) {
      sh.append(el("div", "flabel", "승인 대기"));
      const l = el("div", "list");
      S.requests.forEach((r) => {
        const it = el("div", "it"); it.append(el("span", null, `${r.name || ""} ${r.email}`));
        const acts = el("div", "it-acts");
        // 거절: 요청만 지움 (한 번 더 눌러야 실행). 거절된 사람은 다시 요청을 보낼 수 있음
        let armed = false;
        const rej = btn("reject", "거절", async () => {
          if (!armed) { armed = true; rej.textContent = "한 번 더 누르면 거절"; return; }
          try { await F.deleteDoc(F.doc(db, "requests", r.uid)); toast(`${r.name || r.email} 요청을 거절했습니다`); openMembers(); }
          catch (e) { toast("거절하지 못했습니다. 잠시 후 다시 시도하세요."); }
        });
        acts.append(rej);
        acts.append(btn(null, "승인", async () => {
          await F.updateDoc(accRef, { members: F.arrayUnion(String(r.email).toLowerCase()) });
          // 요청할 때 입력한 이름을 표시 이름으로 미리 넣어 둠
          if (r.name) await F.setDoc(F.doc(db, "att", r.uid), { nick: r.name, email: r.email }, { merge: true }).catch(() => {});
          await F.deleteDoc(F.doc(db, "requests", r.uid)); toast(`${r.email} 승인했습니다`); openMembers();
        }));
        it.append(acts);
        l.append(it);
      });
      sh.append(l);
    }
    sh.append(el("div", "flabel", "멤버"));
    const l = el("div", "list");
    const label = (m) => { const uid = Object.keys(S.docs).find((x) => (S.docs[x].email || "").toLowerCase() === m); return uid && S.docs[uid].nick ? `${S.docs[uid].nick} · ${m}` : m; };
    const uidOf = (m) => Object.keys(S.docs).find((x) => (S.docs[x].email || "").toLowerCase() === m);
    // 이름 변경은 관리자만: 기록이 있는(한 번이라도 로그인한) 사람은 '이름' 버튼으로 바꿈
    const nameBtn = (m) => { const u = uidOf(m); if (!u) return null; return btn(null, "이름", () => openName(false, u)); };
    // 근무 형태(일반/연봉직): 누를 때마다 바뀜
    const typeBtn = (m) => {
      const u = uidOf(m); if (!u) return null;
      const sal = !!S.docs[u].salary;
      const b = btn(sal ? "sal on" : "sal", sal ? "연봉직" : "일반", () => {
        saveProfile(u, { salary: !sal }); toast(`${nameOf(u)}: ${sal ? "일반" : "연봉직"}으로 바꿨습니다`); openMembers();
      });
      b.title = "근무 형태 바꾸기"; return b;
    };
    S.access.admins.forEach((m) => { const it = el("div", "it"); it.append(el("span", null, label(m))); const a = el("div", "it-acts"); const nb = nameBtn(m); if (nb) a.append(nb); const tb = typeBtn(m); if (tb) a.append(tb); a.append(el("span", "small", "관리자")); it.append(a); l.append(it); });
    S.access.members.filter((m) => !S.access.admins.includes(m)).forEach((m) => {
      const it = el("div", "it"); it.append(el("span", null, label(m)));
      const acts = el("div", "it-acts"); const nb = nameBtn(m); if (nb) acts.append(nb); const tb = typeBtn(m); if (tb) acts.append(tb);
      let armed = false;
      const rm = btn(null, "제외", async () => { if (!armed) { armed = true; rm.textContent = "한 번 더"; return; } await F.updateDoc(accRef, { members: F.arrayRemove(m) }); toast("제외했습니다"); openMembers(); });
      acts.append(rm); it.append(acts); l.append(it);
    });
    sh.append(l);
    const addF = field("mb-add", "이메일로 미리 추가", "email", "", { placeholder: "name@gmail.com" }); sh.append(addF);
    const act = el("div", "sheet-actions");
    act.append(btn("ghost", "닫기", closeSheet), btn("primary green", "추가", async () => {
      const v = $("#mb-add").value.trim().toLowerCase(); if (!/^\S+@\S+\.\S+$/.test(v)) { toast("이메일 형식을 확인하세요"); return; }
      await F.updateDoc(accRef, { members: F.arrayUnion(v) }); toast(`${v} 추가했습니다`); openMembers();
    }));
    sh.append(act);
  });
}

// ---------------- helpers ----------------
function clean(o) { const r = {}; Object.entries(o).forEach(([k, v]) => { if (v !== null && v !== undefined && v !== "") r[k] = v; }); return r; }
let tt; function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => (t.hidden = true), 2600); }

// ---------------- events ----------------
$("#tab-me").onclick = () => { S.tab = "me"; render(); };
$("#tab-team").onclick = () => { S.tab = "team"; render(); };
function shiftMonth(n) {
  S.month = new Date(S.month.getFullYear(), S.month.getMonth() + n, 1); render();
  const g = $("#days"); g.classList.remove("slide-l", "slide-r"); void g.offsetWidth; g.classList.add(n > 0 ? "slide-l" : "slide-r");
}
$$(".prev").forEach((b) => (b.onclick = () => shiftMonth(-1)));
$$(".next").forEach((b) => (b.onclick = () => shiftMonth(1)));

// 달력 좌우 스와이프: 왼쪽으로 밀면 다음 달, 오른쪽으로 밀면 이전 달
(() => {
  const area = document.querySelector("#view-me .cal");
  let x0 = null, y0 = null, t0 = 0, swiped = false;
  area.addEventListener("touchstart", (e) => { if (e.touches.length !== 1) { x0 = null; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); swiped = false; }, { passive: true });
  area.addEventListener("touchend", (e) => {
    if (x0 === null) return;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - t0 < 800) { swiped = true; shiftMonth(dx < 0 ? 1 : -1); }
  }, { passive: true });
  // 스와이프 직후 날짜가 눌려 편집창이 열리지 않도록 막음
  area.addEventListener("click", (e) => { if (swiped) { e.stopPropagation(); e.preventDefault(); swiped = false; } }, true);
})();
$$(".this-month").forEach((b) => (b.onclick = () => { const n = new Date(); S.month = new Date(n.getFullYear(), n.getMonth(), 1); render(); }));
$("#btn-settings").onclick = openSettings;
// 화면 폭이 바뀌면(가로/세로 회전) 달력 다시 그림
matchMedia("(max-width:600px)").addEventListener("change", () => render());
$("#btn-members").onclick = openMembers;

// 출근 버튼은 비활성(자동 출근). 퇴근만 누름
$("#btn-out").onclick = () => openCheckout();

// 오늘 휴가: 오전반차 / 오후반차 / 연차 (다시 누르면 취소)
let leaveArm = null;
// 잔업불가: 오늘은 잔업을 할 수 없다는 표시 (휴가가 아니라 근무·반차와 함께 켤 수 있음, 다시 누르면 끔)
// 특근불가: 표시만 (계산 영향 없음), 다시 누르면 끔
$("#leave-row button[data-flag=noHW]").onclick = () => {
  const uid = S.myId, k = dkey(new Date()), e = docOf(uid).days[k] || {};
  if (e.type === "leave") return;
  const next = clean({ ...e, noHW: e.noHW ? null : true });
  saveDay(uid, k, Object.keys(next).length ? next : null);
  toast(e.noHW ? "특근불가를 껐습니다" : "오늘 특근불가로 표시했습니다");
};
$("#leave-row button[data-flag=noOT]").onclick = () => {
  const uid = S.myId, k = dkey(new Date()), e = docOf(uid).days[k] || {};
  if (e.type === "leave") return;
  const next = clean({ ...e, noOT: e.noOT ? null : true });
  // 켜면 잔업 0, 끄면 이미 찍은 퇴근 시각으로 잔업 다시 계산 (특근일은 그대로)
  if (e.type !== "holiday" && next.out) next.ot = !e.noOT || next.type === "pm" ? 0 : suggestOT(next.out, stdOf(uid));
  saveDay(uid, k, Object.keys(next).length ? next : null);
  toast(e.noOT ? "잔업불가를 껐습니다" : "오늘 잔업불가로 표시했습니다");
};
// 구분을 바꿀 때 이미 찍은 퇴근이 있으면 잔업/특근 시간을 새 구분에 맞게 다시 계산
function retype(e, t, std) {
  const r = { ...e, type: t };
  if (t === "holiday") delete r.noOT;
  if (r.out) {
    if (t === "holiday") { r.hw = holidayHours(r.in || std.start, r.out, std); delete r.ot; }
    else { delete r.hw; r.ot = t === "pm" || r.noOT ? 0 : suggestOT(r.out, std); }
  }
  return clean(r);
}
$$("#leave-row button[data-type]").forEach((b) => (b.onclick = () => {
  const uid = S.myId, k = dkey(new Date()), e = docOf(uid).days[k] || {}, t = b.dataset.type, std = stdOf(uid);
  const on = t === "holiday" ? e.type === "holiday" || (!e.type && isOffDay(k)) : e.type === t;
  if (on) { // 취소 → 근무
    const rest = retype(e, "work", std);
    saveDay(uid, k, t === "holiday" || rest.in || rest.noOT || rest.noHW ? rest : null); toast(`${TYPES[t]} 취소했습니다`); return;
  }
  if (t === "leave" && e.in && leaveArm !== k) { leaveArm = k; toast("출근 기록이 있습니다. 연차를 한 번 더 누르면 연차로 바꿉니다"); return; }
  leaveArm = null;
  saveDay(uid, k, t === "leave" ? clean({ type: "leave", note: e.note }) : retype(e, t, std));
  toast(`오늘 ${TYPES[t]}로 기록했습니다`);
}));

function tick() { $("#clock").textContent = hm(new Date()); }
tick(); setInterval(tick, 10000);
let dayNow = dkey(new Date());
setInterval(() => { if (dkey(new Date()) !== dayNow) { dayNow = dkey(new Date()); render(); } }, 60000);
window.addEventListener("online", () => { S.stale = false; render(); });
window.addEventListener("offline", () => { S.stale = true; render(); });

// gate buttons
$("#btn-google").onclick = async () => {
  const { A, auth } = FBX; const provider = new A.GoogleAuthProvider(); provider.setCustomParameters({ prompt: "select_account" });
  try { await A.signInWithPopup(auth, provider); }
  catch (e) {
    if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment", "auth/cancelled-popup-request"].includes(e.code)) { await A.signInWithRedirect(auth, provider); return; }
    if (e.code === "auth/unauthorized-domain") { toast("이 주소가 Firebase 승인 도메인에 없습니다. README의 4단계를 확인하세요."); return; }
    if (e.code !== "auth/popup-closed-by-user") toast("로그인하지 못했습니다: " + e.code);
  }
};
$("#btn-gate-logout").onclick = () => FBX && FBX.A.signOut(FBX.auth);
$("#whoami").onclick = () => (S.isAdmin ? openName(false) : toast("이름은 관리자만 바꿀 수 있습니다"));
$("#gate-name").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const name = $("#gate-name-input").value.trim();
  if (!name) { toast("이름을 입력하세요"); return; }
  if (!FBX) { toast("데모 모드에서는 요청을 보내지 않습니다"); return; }
  const { F, db } = FBX, u = S._user;
  try {
    await F.setDoc(F.doc(db, "requests", u.uid), { email: u.email, name, at: F.serverTimestamp() });
    S.myRequest = { email: u.email, name }; showGate("pending"); toast("승인 요청을 보냈습니다");
  } catch (e) { toast("요청을 보내지 못했습니다. 잠시 후 다시 시도하세요."); }
});
$("#btn-setup").onclick = async () => {
  const { F, db } = FBX;
  try { await F.setDoc(F.doc(db, "config", "access"), { admins: [S.myEmail], members: [] }); toast("관리자로 등록했습니다"); }
  catch (e) { toast("등록하지 못했습니다. 이미 관리자가 있거나 규칙이 배포되지 않았습니다."); }
};

// 휴대폰: 아래 고정된 출근·퇴근 카드 높이를 CSS에 알려 달력이 남는 공간을 딱 맞게 채우도록 함
if (window.ResizeObserver) new ResizeObserver(() => {
  const h = $("#punch").offsetHeight;
  if (h) document.documentElement.style.setProperty("--punch-h", h + "px");
  fitCalendar();
}).observe($("#punch"));

// 이미 홈 화면 앱으로 실행 중이면 "앱으로 사용법" 버튼 숨김
if (navigator.standalone || matchMedia("(display-mode: standalone)").matches) { $("#app-guide").hidden = true; document.documentElement.classList.add("standalone"); }

// 확대·축소 막기 (아이폰은 viewport 설정만으로는 두 손가락 확대를 막지 않음)
["gesturestart", "gesturechange", "gestureend"].forEach((t) => document.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
document.addEventListener("touchmove", (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
// 가로 화면 고정 시도 (안드로이드 홈 화면 앱에서 동작, 아이폰은 미지원이라 세로 안내 표시)
try { screen.orientation && screen.orientation.lock && screen.orientation.lock("portrait").catch(() => {}); } catch (_) {}

// 새 버전 바로 반영: github.io는 파일을 휴대폰에 10분간 저장해 두므로,
// 저장본을 건너뛰고 서버에서 새로 받아 둔 뒤 새로고침한다.
const APP_FILES = ["./", "index.html", "app.js", "firebase-config.js"];
async function freshReload() {
  try { await Promise.all(APP_FILES.map((u) => fetch(u, { cache: "reload" }))); } catch (_) {}
  location.reload();
}
// 배포가 끝나면 열려 있는 앱도 알아서 새 버전으로 바뀜 (15초마다, 그리고 앱으로 돌아올 때 확인)
(() => {
  if (location.protocol !== "https:" && location.hostname !== "localhost") return;
  const sig = async () => {
    const r = await fetch("./", { cache: "no-store" });
    const r2 = await fetch("app.js", { cache: "no-store" });
    if (!r.ok || !r2.ok) throw new Error("check failed");
    return (await r.text()).length + ":" + (await r2.text());
  };
  let base = null, busy = false;
  sig().then((s) => (base = s)).catch(() => {});
  const check = async () => {
    if (busy || document.hidden) return;
    busy = true;
    try {
      const s = await sig();
      if (base === null) base = s;
      else if (s !== base && !document.querySelector(".scrim")) { toast("새 버전으로 바꿉니다"); freshReload(); }
    } catch (_) {}
    busy = false;
  };
  setInterval(check, 15000); // 화면이 켜져 있을 때만 확인 (document.hidden이면 건너뜀)
  document.addEventListener("visibilitychange", check);
})();

// 당겨서 새로고침: 화면 맨 위에서 아래로 반쯤 당겼다 놓으면 새로고침 (홈 화면 앱에서도 동작)
(() => {
  const ind = document.createElement("div");
  ind.id = "ptr"; ind.setAttribute("aria-hidden", "true");
  ind.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/></svg>';
  document.body.append(ind);
  const MAX = 130;   // 표시가 내려오는 최대 거리
  const NEED = 80;   // 이만큼(손가락 약 160px) 당기면 새로고침
  let y0 = null, d = 0;
  const set = (v) => {
    d = v;
    ind.style.transform = `translate(-50%, ${v - 50}px) rotate(${v * 3}deg)`;
    ind.style.opacity = Math.min(1, v / 40);
    ind.classList.toggle("ready", v >= NEED);
  };
  addEventListener("touchstart", (e) => {
    y0 = null;
    if (e.touches.length !== 1 || scrollY > 0 || document.querySelector(".scrim")) return;
    y0 = e.touches[0].clientY; ind.style.transition = "none";
  }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (y0 === null) return;
    const dy = e.touches[0].clientY - y0;
    if (dy <= 0 || scrollY > 0) { if (d) set(0); return; }
    set(Math.min(MAX, dy * 0.5));
  }, { passive: true });
  const end = () => {
    if (y0 === null) return;
    y0 = null; ind.style.transition = "";
    if (d >= NEED) { ind.classList.add("spin"); set(NEED); freshReload(); }
    else set(0);
  };
  addEventListener("touchend", end, { passive: true });
  addEventListener("touchcancel", end, { passive: true });
})();

// ---------------- boot ----------------
if (DEMO) {
  store = demoStore();
  S.myId = "demo_me"; S.viewUid = "demo_me"; S.isAdmin = true; S.myEmail = "demo@example.com";
  const screen = params.get("screen"); // 미리보기용: ?demo&screen=login|pending|setup
  if (screen) showGate(screen); else startApp();
} else {
  showGate("loading");
  firebaseBoot().catch((e) => { console.error(e); showGate("error", e.code || e.message); });
}
