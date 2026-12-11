// [로그인 확인] head 에서 defer·async 없이 읽는다: 화면을 그리기 전에 로그인 화면으로 보내야 하기 때문.
// window.wafersLoginUrl 은 대시보드의 로그아웃 버튼도 쓴다.
'use strict';

// 로그인 기록 저장 키 (sessionStorage). 대시보드 스크립트도 이 이름을 쓴다. login.html 의 SESSION_KEY 와 같아야 한다.
const WAFERS_SESSION_KEY = 'wafers.option-2.session';

// 로그인 화면 주소: 데이터 출처 설정(?api_base=, ?api=off)·재생 시점(?replay=)·처음 선택 모듈(?module=)은 로그인 화면을 거쳐도 빠지지 않게 같이 넘긴다
// (예: 로컬 API 로 연 화면이 로그인 확인·로그아웃 뒤 운영 중계 기본값으로 바뀌지 않게)
window.wafersLoginUrl = flag => {
  const next = new URLSearchParams(flag);
  const here = new URLSearchParams(location.search);
  for (const key of ['api_base', 'api', 'replay', 'module']) if (here.has(key)) next.set(key, here.get(key));   // login.html 의 CARRY_PARAMS 와 같게
  return './login.html?' + next.toString();
};
// [로그인 확인] 이 탭에 로그인 기록(sessionStorage)이 없으면 화면을 그리기 전에 로그인 화면으로 보낸다
(() => {
  let signedIn = true;                                         // 저장소를 못 쓰는 환경이면 막지 않는다
  try { signedIn = Boolean(sessionStorage.getItem(WAFERS_SESSION_KEY)); } catch { /* 저장소 사용 불가 */ }
  if (signedIn) return;
  document.documentElement.style.visibility = 'hidden';        // 대시보드가 잠깐 보이지 않게 가림
  location.replace(window.wafersLoginUrl('required=1'));        // replace: 방문 기록에 대시보드를 남기지 않음
})();
// 로그아웃 후 브라우저 뒤로 가기로 캐시된 화면(bfcache)이 다시 보이는 경우도 확인한다
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  let signedIn = true;
  try { signedIn = Boolean(sessionStorage.getItem(WAFERS_SESSION_KEY)); } catch { /* 저장소 사용 불가 */ }
  if (!signedIn) {
    document.documentElement.style.visibility = 'hidden';
    location.replace(window.wafersLoginUrl('required=1'));
  }
});
