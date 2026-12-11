// 근거 보기 창(#risk-evidence)의 '점검 권장 위치' 설비 절면도 카드. evidence.js 가 evidenceOverlay.showCutaway() 로 부른다.
// 일반 script(전역 범위 공유): 최상위 이름 evidenceOverlay 가 다른 파일과 겹치면 안 된다. 로드 순서는 index.html 참고.
// - showCutaway(근거 요인, 예측 문구): assets/ion-mill-v3.html 을 iframe 으로 열어 해당 부품(part)을 강조한다. 요인이 없으면 카드를 숨긴다.
// - 화면 폭 900px 이상이면 창 옆 무대(.evidence-cutaway-stage), 좁으면 접힘(.evidence-cutaway-fold) 안으로 카드를 옮긴다.
// - iframe 이 보내는 ion-mill:resize(높이)·ion-mill:close 메시지는 같은 출처일 때만 받는다. 스타일은 css/evidence-cutaway.css.
const evidenceOverlay = (() => {
  const drawer = document.querySelector('#risk-evidence');
  const panel = drawer.querySelector('.evidence-panel');
  const stage = drawer.querySelector('.evidence-cutaway-stage');
  const fold = drawer.querySelector('.evidence-cutaway-fold');
  const card = drawer.querySelector('.evidence-cutaway-card');
  const context = card.querySelector('.evidence-cutaway-context');
  const frame = card.querySelector('iframe');
  const sideBySide = window.matchMedia('(min-width: 900px)');
  const frameOrigin = location.protocol === 'file:' ? 'null' : location.origin;
  let revealTimer;

  function resetReveal() {
    window.clearTimeout(revealTimer);
    delete card.dataset.ready;
  }

  function revealCutaway() {
    window.clearTimeout(revealTimer);
    if (drawer.open && !card.hidden && frame.hasAttribute('src')) card.dataset.ready = 'true';
  }

  function placeCutaway() {
    stage.hidden = card.hidden || !sideBySide.matches;
    fold.hidden = card.hidden || sideBySide.matches;
    const host = sideBySide.matches ? stage : fold;
    if (card.parentElement !== host) {
      resetReveal();
      host.append(card);
    }
  }

  function showCutaway(factor, predictionContext) {
    resetReveal();
    card.hidden = !factor;
    fold.open = false;
    placeCutaway();
    frame.style.removeProperty('height');
    if (!factor) {
      frame.removeAttribute('src');
      return;
    }
    const [, name, , part] = factor;
    context.textContent = predictionContext;
    frame.title = `${predictionContext} 설비 단면도`;
    const query = new URLSearchParams({ embed: '1', view: 'alarm', part, desc: name, theme: document.documentElement.dataset.theme || 'light' });   // 절면도도 같은 테마로
    query.set('v', '20261211b');   // 절면도 파일을 고치면 이 번호를 올린다 (브라우저 캐시 갱신)
    frame.src = `./assets/ion-mill-v3.html?${query}`;
  }

  sideBySide.addEventListener('change', placeCutaway);
  frame.addEventListener('load', () => {
    if (!frame.hasAttribute('src') || card.hasAttribute('data-ready')) return;
    // 높이 메시지가 오지 않아도 로드된 절면도는 표시한다.
    window.clearTimeout(revealTimer);
    revealTimer = window.setTimeout(revealCutaway, 250);
  });
  drawer.addEventListener('click', (event) => {
    if (event.target === drawer || event.target === stage) drawer.close();
  });
  drawer.addEventListener('close', () => {
    if (!drawer.open) showCutaway();
  });
  window.addEventListener('message', (event) => {
    if (!drawer.open || card.hidden || event.source !== frame.contentWindow || event.origin !== frameOrigin) return;
    const height = event.data?.height;
    if (event.data?.type === 'ion-mill:resize' && Number.isFinite(height) && height > 0) {
      frame.style.height = `${Math.max(300, Math.min(960, height))}px`;   // 높이 상한 680→960px (단면도 확대 · 2026-12-11)
      revealCutaway();
    }
    if (event.data?.type === 'ion-mill:close') drawer.close();
  });

  return { panel, showCutaway };
})();
