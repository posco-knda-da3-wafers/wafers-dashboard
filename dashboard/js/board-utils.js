// 공용 도우미: DOM 찾기·만들기, 숫자·시각 글자, KST 시각 형식, 화면 기준 시각, 로그인 사용자 이름. 다른 화면 파일보다 먼저 읽는다 (board-data.js 가 riskText 를 바로 씀).
// 일반 script(전역 범위 공유): 최상위 이름이 다른 파일과 겹치면 안 된다. 로드 순서는 index.html 참고.
'use strict';

// 서버 데이터로 열렸는지 (api-adapter.js 가 서버 값을 넣었을 때만 true)
const isServerMode = () => window.wafersApi?.state?.mode === 'server';

// 로그인 화면이 sessionStorage 에 남긴 예시 계정 { role, account } (없으면 빈 객체)
function readSession() {
  try { return JSON.parse(sessionStorage.getItem(WAFERS_SESSION_KEY)) ?? {}; } catch { return {}; }
}

// 창(dialog)을 여는 동안 페이지 스크롤을 막아 생기는 가로 밀림을 스크롤바 폭만큼 메운다
function lockPageScroll() {
  const root = document.documentElement;
  root.style.setProperty('--modal-scrollbar', `${window.innerWidth - root.clientWidth}px`);
}
function unlockPageScroll() {
  document.documentElement.style.removeProperty('--modal-scrollbar');
}

// [기록 기준 시각] 서버 모드에서는 서버 데이터의 시각(화면 기준 시각)에 맞춰 기록한다.
// 서버 시각이 실제 날짜와 다르기 때문(예: 2000년) — 실제 지금으로 쓰면 기록이 목록 맨 위로 가고 차트에 못 올림
function boardNow() {
  const base = isServerMode() ? Date.parse(demo.snapshot) : NaN;     // demo.snapshot = 고른 모듈의 as_of (KST)
  return Number.isFinite(base) ? new Date(base) : new Date();   // 없으면 실제 지금
}
// 지금 로그인한 사람 이름 (예시 계정 ID가 없으면 로그인 역할의 책임자)
function actorName() {
  const session = readSession();
  return session.account || (demoUsers[session.role] ?? demoUsers.operations);
}

const byId = id => document.getElementById(id);

const hourMs = 3600000;
const CHART_HOURS = 12;   // 추이 그래프 구간(시간). api-adapter.js 는 이 값을 읽어 서버에 같은 구간을 요청한다
// 화면 문구의 예측 구간(시간): six = P1 짧은 구간(3시간), day = P2 긴 구간(12시간). 이름 six/day 는 초기 6h·24h 시안에서 온 내부 이름이다
const HORIZON_HOURS = { six: 3, day: 12 };
// 경보가 어느 예측 구간에서 났는지 → '3시간' / '12시간' (서버 경보 등급 P1 → six, P2 → day. 모르면 3시간)
const alarmHorizonText = alarm => `${HORIZON_HOURS[alarm?.horizon === 'day' ? 'day' : 'six']}시간`;
// 고압 재가동 규칙 경보(서버 PRESSURE_HIGH_R2·R4 → horizon 'rule')인지. 확률 예측 경보가 아니라서 '당시 n시간 %' 를 붙이지 않는다
const isRuleAlarm = alarm => alarm?.horizon === 'rule';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function riskText(value) {
  return Number.isFinite(value) ? `${value.toFixed(1)}%` : '—';
}

function dateText(value) {
  if (!value) return '';
  return `${value.slice(0, 10).replaceAll('-', '.')} ${value.slice(11, 16)}`.trim();   // 시각이 없으면 날짜만
}
// 밀리초 시각 → 'YYYY.MM.DD HH:MM' (KST)
// 시각 문자열 → 'HH:MM' (KST). 비었거나 날짜가 아니면 '' 를 돌려준다
// (Intl 의 format(NaN) 은 RangeError 를 던져 화면 그리기 전체가 멈춘다 — 발령 시각 없는 경보 D-08)
const clockText = value => {
  const ms = Date.parse(value ?? '');
  return Number.isFinite(ms) ? kstTime.format(ms) : '';
};
const stampText = ms => `${kstDate.format(ms).replaceAll('-', '.')} ${kstTime.format(ms)}`;

const kstTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const kstDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
const kstDay = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', day: 'numeric' });
