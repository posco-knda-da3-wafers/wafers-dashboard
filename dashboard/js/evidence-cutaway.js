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
    frame.title = `${predictionContext} 설비 절면도`;
    const query = new URLSearchParams({ embed: '1', view: 'alarm', part, desc: name, theme: document.documentElement.dataset.theme || 'light' });   // 절면도도 같은 테마로
    query.set('v', '20261210a');   // 절면도 파일을 고치면 이 번호를 올린다 (브라우저 캐시 갱신)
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
      frame.style.height = `${Math.max(300, Math.min(680, height))}px`;
      revealCutaway();
    }
    if (event.data?.type === 'ion-mill:close') drawer.close();
  });

  return { panel, showCutaway };
})();
