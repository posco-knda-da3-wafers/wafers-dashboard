// [화면 안내 오버레이] 로그인 후 첫 접속에 한 번 뜨는 3단계 클릭형 안내. 헤더의 ? 버튼으로 언제든 다시 연다.
// 시안: mockups/overlay/steps/guide-step1~3.png, guide-steps.html
// - 1/3 현황 파악(①모듈별 현황·필터 ②위험도 요약 ③위험 추이), 2/3 원인과 대응(④근거 보기 ④-1근거 창 ⑤경보 확인·조치 기록),
//   3/3 모델 정보와 화면 도구(⑥모델 정보 ⑥-1모델 창 ⑦재생 막대·화면 밝기)
// - 화면 아무 곳 클릭·→·Enter: 다음, ←: 이전, Esc·건너뛰기: 닫기. 마지막 단계 버튼은 '시작하기'.
// - 말풍선 위치는 열 때마다 실제 요소 위치(getBoundingClientRect)로 계산하고, 스크롤·창 크기·테마가 바뀌면 다시 계산한다.
// - 넓은 화면은 한 단계의 항목을 한꺼번에, 좁거나 낮은 화면(또는 한 화면에 다 안 들어가면)은 항목을 하나씩 보여 준다.
// - ④-1·⑥-1 은 실제 창 내용을 복제해 작게 줄인 미리보기로 설명한다 (실제 창은 열지 않음).
// 저장: localStorage 'wafers.guide.hide' = '1' 이면 자동으로 띄우지 않음(다시 보지 않기).
//       sessionStorage 'wafers.guide.seen' = 로그인 시각 → 같은 로그인에서 새로고침해도 다시 자동 표시하지 않음.
// 일반 script(전역 범위 공유)라 모든 이름을 IIFE 안에 둔다. 다른 화면 파일의 값(demo, openEvidence 등)은 읽기만 한다.
'use strict';
(() => {
  const HIDE_KEY = 'wafers.guide.hide';                 // 다시 보지 않기 (브라우저에 계속 남음)
  const SEEN_KEY = 'wafers.guide.seen';                 // 이번 로그인에서 이미 자동으로 보여 줌 (탭 단위)
  const SESSION_KEY = 'wafers.option-2.session';        // 로그인 기록 (auth-guard.js 의 WAFERS_SESSION_KEY 와 같음)
  const WIDE_MIN_W = 900;                               // 이보다 좁으면 항목을 하나씩 보여 준다
  const WIDE_MIN_H = 600;                               // 이보다 낮아도 하나씩
  const GAP = 14;                                       // 대상 테두리와 말풍선 사이 간격
  const EDGE = 12;                                      // 화면 가장자리 여백
  const RING_PAD = 6;                                   // 대상 요소 둘레 강조 테두리 여백
  const CIRCLED = { 1: '①', 2: '②', 3: '③', 4: '④', 5: '⑤', 6: '⑥', 7: '⑦' };

  const $ = (selector, root = document) => root.querySelector(selector);
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const circled = no => String(no).replace(/^\d/, digit => CIRCLED[digit] ?? digit);   // '4-1' → '④-1'
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  // ===== 화면에 실제로 보이는 문구에서 값 읽기 (상수가 바뀌어도 안내가 따라가게) =====
  const textOf = selector => ($(selector)?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const deltaLabel = () => {                            // 위험도 요약 카드의 'N시간 전 대비'
    const found = textOf('#risk-brief-delta-label').match(/\d+\s*시간\s*전/);
    return found ? `${found[0]} 대비` : '이전 대비';
  };
  const chartWindow = () => {                           // 추이 그래프 아래 '최근 N시간'
    const found = textOf('#chart-period').match(/최근\s*\d+\s*시간/);
    return found ? found[0] : '최근';
  };
  const compact = () => window.matchMedia('(max-width: 960px)').matches;   // board-state.js 의 좁은 화면 배치 기준과 같음
  // 예측 구간 글자 '3시간·12시간'
  // model = true: 모델 정보 창 설명용(모델 버전의 실제 예측 구간). false: 화면 카드·그래프 글자와 같은 구간
  const horizonText = (model = false) => {
    try {
      const [short, long] = model && typeof modelHorizons === 'function' ? modelHorizons() : [HORIZON_HOURS.six, HORIZON_HOURS.day];
      return `${short}시간·${long}시간`;
    } catch { return '3시간·12시간'; }
  };
  const stepMinutes = () => {                           // 모델 예측 간격 (board-data.js 의 demo.model.stepMinutes)
    try { return Number(demo?.model?.stepMinutes) || 10; } catch { return 10; }   // demo 가 없으면 기본 10분
  };

  // ===== 단계 정의 =====
  // targets: 강조할 대상 묶음 목록. 묶음 하나 = 선택자 여러 개의 합친 영역 = 테두리 하나. 보이는 요소만 쓴다.
  // anchor: 말풍선이 가리킬 묶음 번호. preview: 미리보기 카드 종류('evidence' | 'model').
  const STEPS = [
    {
      title: '1단계 · 현황 파악',
      lead: '지금 어떤 설비가 위험한지 한눈에 봅니다',
      items: [
        { no: '1', title: '모듈별 현황 · 상태 필터', anchor: 1,
          targets: [['.masthead-controls'], ['#equipment', '#module-picker > summary']],
          text: () => `칸 색이 모듈 상태(정상·관찰·우선 점검·대기)입니다. 칸을 누르면 ${compact() ? '위험도·그래프·조치 기록' : '오른쪽 내용'}이 그 모듈로 바뀌고, 상태 필터로 원하는 상태만 골라 봅니다.`
            + (compact() ? ' 좁은 화면에서는 ‘모듈 선택’을 펼치면 모듈별 현황이 보입니다.' : '') },
        { no: '2', title: '위험도 요약',
          targets: [['#risk-brief .section-heading', '#risk-brief-summary']],
          text: () => `고른 모듈의 향후 3시간 위험도, ${deltaLabel()} 증감, 경보 경과 시간과 먼저 볼 부위(권장 조치)를 보여 줍니다.` },
        { no: '3', title: '위험 추이',
          targets: [['#chart-slot']],
          text: () => `${chartWindow()} 위험도 그래프입니다. 점선이 ${horizonText()} 경보 기준선이며, ‘확대 보기’로 크게 봅니다.` },
      ],
    },
    {
      title: '2단계 · 원인과 대응',
      lead: '위험이 오른 이유를 확인하고 경보에 대응합니다',
      items: [
        { no: '4', title: '근거 보기',
          targets: [['.readings']],
          text: () => `향후 ${horizonText()} 위험도 아래 ‘근거 보기’를 누르면 ④-1 근거 창이 열립니다.` },
        { no: '4-1', title: '근거 창', preview: 'evidence', sub: '‘근거 보기’를 누르면 오른쪽에서 열립니다',
          points: () => [
            ['가', '부위별 위험 비중', '어느 부위가 위험을 얼마나 차지하는지와 권장 조치'],
            ['나', '주요 영향 요인', '위험을 높이고 낮춘 요인 상위 목록 (전체 보기 가능)'],
            ['다', '점검 권장 위치', '의심 부위를 설비 단면도에서 바로 짚어 줍니다'],
          ] },
        { no: '5', title: '경보 확인 · 조치 기록', anchor: 1,
          targets: [['#alarm-ack > :not([hidden])'], ['#history .section-heading', '#history-filter']],
          text: () => '새 경보는 ‘경보 확인’으로 받고, 점검·조치 내용은 ‘+ 조치 기록’으로 남깁니다. 기록은 이 목록에 시간순으로 쌓입니다.' },
      ],
    },
    {
      title: '3단계 · 모델 정보와 화면 도구',
      lead: '예측 모델을 확인하고 지난 시점을 다시 봅니다',
      items: [
        { no: '6', title: '모델 정보',
          targets: [['#model-open']],
          text: () => '누르면 ⑥-1 모델 정보 창이 열립니다.' },
        { no: '6-1', title: '모델 정보 창', preview: 'model', sub: '‘모델 정보’를 누르면 가운데에 열립니다',
          points: () => [
            ['가', '운영 중인 모델', `모델 버전과 예측 간격(${stepMinutes()}분마다 ${horizonText(true)} 위험도 계산)`],
            ['나', '경보 기준', '우선 점검·관찰이 언제 울리는지 기준값과 함께 보여줍니다'],
          ],
          note: '창을 내리면 성능 지표 4개와 접힌 상세 보기(레지스트리 버전·판정 세부)가 이어집니다.' },
        { no: '7', title: '재생 막대 · 화면 밝기',
          targets: [['.replay-bar', '.replay-fold'], ['[data-theme-toggle]', '#guide-open']],
          text: () => '지난 시점을 재생해 위험 변화를 다시 봅니다. 오른쪽 해/달 버튼은 밝은·어두운 화면 전환, ? 버튼은 이 안내 다시 보기입니다.' },
      ],
    },
  ];

  // ===== 상태 =====
  let root = null;            // 안내 층 (.guide-overlay)
  let panel = null;           // 아래 조작 패널
  let hideBox = null;         // '다시 보지 않기' 체크
  let stepIndex = 0;          // 지금 단계 (0~2)
  let subIndex = 0;           // 하나씩 모드에서 단계 안 항목 번호
  let mode = 'all';           // 'all' 한꺼번에 | 'seq' 하나씩
  let shown = [];             // 지금 그린 항목들 (요소와 위치 계산 정보)
  let opener = null;          // 열기 전 초점 (닫으면 돌려줌)
  let savedScroll = 0;        // 열기 전 스크롤 위치 (닫으면 돌려줌)
  let frame = 0;              // 위치 다시 계산 예약 (requestAnimationFrame)
  let resizeWatch = null;
  const seqSteps = new Set();   // 한꺼번에 놓으면 말풍선끼리 겹치는 단계 → 하나씩 보여 준다 (창 크기가 바뀌면 다시 판단)

  // ===== 요소 찾기·영역 계산 =====
  const visible = node => {
    if (!node || node.closest('[hidden]')) return false;
    if (node.checkVisibility && !node.checkVisibility()) return false;   // 닫힌 <details> 안(좁은 화면의 상태판) 등
    const box = node.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  };
  // 선택자 묶음 → 보이는 요소들 (각 선택자의 모든 일치 요소)
  const groupNodes = selectors => selectors.flatMap(selector => [...document.querySelectorAll(selector)]).filter(visible);
  // 여러 요소를 감싸는 영역 (화면 좌표)
  const unionRect = nodes => {
    const boxes = nodes.map(node => node.getBoundingClientRect());
    const left = Math.min(...boxes.map(b => b.left)), top = Math.min(...boxes.map(b => b.top));
    const right = Math.max(...boxes.map(b => b.right)), bottom = Math.max(...boxes.map(b => b.bottom));
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  };
  const pad = (rect, size) => ({ left: rect.left - size, top: rect.top - size, right: rect.right + size, bottom: rect.bottom + size, width: rect.width + size * 2, height: rect.height + size * 2 });
  const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  // 두 영역이 겹치는 넓이 (겹치지 않으면 0)
  const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  // 화면 밖으로 나간 넓이
  const outside = (rect, view) => rect.width * rect.height - overlap(rect, view);
  const topbarBottom = () => Math.max(0, $('.topbar')?.getBoundingClientRect().bottom ?? 0);
  const isFixed = node => Boolean(node.closest('.topbar'));   // 헤더(고정)에 있는 요소는 스크롤과 상관없이 보인다

  // 한 단계에서 실제로 보여 줄 항목들 (대상이 하나도 안 보이는 항목은 건너뜀)
  function itemsOf(index) {
    return STEPS[index].items.filter(item => item.preview || item.targets.some(group => groupNodes(group).length));
  }

  // ===== 열기·닫기 =====
  function open({ auto = false } = {}) {
    if (root && !root.hidden) return;
    if (document.querySelector('dialog[open]')) return;           // 다른 창이 열려 있으면 띄우지 않는다
    build();
    opener = document.activeElement;
    savedScroll = window.scrollY;
    stepIndex = 0;
    subIndex = 0;
    hideBox.checked = readHidden();
    if (auto) markSeen();
    // 안내 뒤 화면은 키보드로 닿지 않게 (말풍선 위치 계산에는 영향 없음)
    document.querySelectorAll('.topbar, #dashboard, .skip-link').forEach(node => { node.inert = true; });
    root.hidden = false;
    // 페이지 맨 아래 대상(최근 조치 기록)도 패널 위로 올릴 수 있게 안내 중에만 아래 여백을 둔다
    document.body.style.paddingBottom = '60vh';
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', onResize);
    window.addEventListener('wafers:themechange', render);
    resizeWatch = new ResizeObserver(schedule);
    resizeWatch.observe(document.body);
    render();
  }

  function close() {
    if (!root || root.hidden) return;
    saveHidden(hideBox.checked);
    root.hidden = true;
    document.body.style.removeProperty('padding-bottom');
    root.querySelectorAll('.guide-stage > *').forEach(node => node.remove());
    shown = [];
    document.querySelectorAll('.topbar, #dashboard, .skip-link').forEach(node => { node.inert = false; });
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('wafers:themechange', render);
    resizeWatch?.disconnect();
    cancelAnimationFrame(frame);
    window.scrollTo({ top: savedScroll, behavior: 'instant' });
    // 초점 돌려주기: ? 버튼으로 열었으면 그 버튼으로
    const target = opener && document.contains(opener) && opener !== document.body ? opener : $('#guide-open');
    target?.focus({ preventScroll: true });
  }

  // ===== 이동 =====
  const lastView = () => stepIndex === STEPS.length - 1 && (mode === 'all' || subIndex >= itemsOf(stepIndex).length - 1);
  function next() {
    if (lastView()) { close(); return; }
    if (mode === 'seq' && subIndex < itemsOf(stepIndex).length - 1) subIndex += 1;
    else { stepIndex += 1; subIndex = 0; }
    render();
  }
  function prev() {
    if (mode === 'seq' && subIndex > 0) subIndex -= 1;
    else if (stepIndex > 0) {
      stepIndex -= 1;
      subIndex = mode === 'seq' ? itemsOf(stepIndex).length - 1 : 0;   // 하나씩 모드면 앞 단계의 마지막 항목으로
    } else return;
    render();
  }

  function onKey(event) {
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key === 'ArrowRight') { event.preventDefault(); next(); return; }
    if (event.key === 'ArrowLeft') { event.preventDefault(); prev(); return; }
    // Enter·스페이스: 버튼·체크 위에서는 그 요소가 처리, 그 밖에서는 다음
    if ((event.key === 'Enter' || event.key === ' ') && !event.target.closest?.('button, input, label')) { event.preventDefault(); next(); return; }
    if (event.key === 'Tab') {                                      // 초점이 패널 밖으로 나가지 않게
      const focusables = [...panel.querySelectorAll('button:not([hidden]), input')].filter(visible);
      if (!focusables.length) return;
      const first = focusables[0], last = focusables[focusables.length - 1];
      if (!panel.contains(document.activeElement)) { event.preventDefault(); first.focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  }

  // ===== 저장 =====
  function readHidden() { try { return localStorage.getItem(HIDE_KEY) === '1'; } catch { return false; } }
  function saveHidden(hide) {
    try { hide ? localStorage.setItem(HIDE_KEY, '1') : localStorage.removeItem(HIDE_KEY); } catch { /* 저장 못 해도 닫기는 한다 */ }
  }
  function loginStamp() {
    try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null')?.at || 'login'; } catch { return 'login'; }
  }
  function seenThisLogin() { try { return sessionStorage.getItem(SEEN_KEY) === loginStamp(); } catch { return true; } }
  function markSeen() { try { sessionStorage.setItem(SEEN_KEY, loginStamp()); } catch { /* 저장 못 해도 안내는 보인다 */ } }

  // ===== 틀 만들기 (처음 한 번) =====
  function build() {
    if (root) return;
    root = make('div', 'guide-overlay');
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'guide-title');
    root.setAttribute('aria-describedby', 'guide-lead');
    // 어둡게 덮는 층: SVG 마스크로 대상 자리만 뚫는다
    root.innerHTML = `<svg class="guide-dim" aria-hidden="true"><defs><mask id="guide-mask"><rect width="100%" height="100%" fill="white"/><g class="guide-holes"></g></mask></defs><rect class="guide-dim-fill" width="100%" height="100%" mask="url(#guide-mask)"/></svg><div class="guide-stage"></div>`;

    panel = make('div', 'guide-panel');
    panel.innerHTML = `
      <div class="guide-panel-top">
        <span class="guide-count"></span>
        <span class="guide-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <h2 id="guide-title"></h2>
      </div>
      <p class="guide-lead" id="guide-lead"></p>
      <p class="guide-sub" aria-live="polite"></p>
      <p class="guide-hint"></p>
      <div class="guide-actions">
        <label><input type="checkbox" class="guide-hide"> 다시 보지 않기</label>
        <button type="button" class="guide-btn" data-act="skip">건너뛰기</button>
        <button type="button" class="guide-btn" data-act="prev">이전</button>
        <button type="button" class="guide-btn is-primary" data-act="next"></button>
      </div>`;
    hideBox = $('.guide-hide', panel);
    // 패널 안 클릭은 '다음'으로 넘기지 않고 버튼 동작만
    panel.addEventListener('click', event => {
      event.stopPropagation();
      const act = event.target.closest('[data-act]')?.dataset.act;
      if (act === 'skip') close();
      if (act === 'prev') prev();
      if (act === 'next') next();
    });
    root.append(panel);
    root.addEventListener('click', next);                          // 화면 아무 곳이나 누르면 다음
    document.body.append(root);
  }

  // ===== 단계 그리기 (요소 만들기). 위치는 layout() 이 정한다 =====
  function chooseMode() {
    if (window.innerWidth < WIDE_MIN_W || window.innerHeight < WIDE_MIN_H || seqSteps.has(stepIndex)) return 'seq';
    // 넓은 화면이라도 단계 대상이 한 화면 높이에 다 안 들어가면 하나씩
    const nodes = itemsOf(stepIndex).flatMap(item => (item.targets ?? []).flatMap(groupNodes)).filter(node => !isFixed(node));
    if (!nodes.length) return 'all';
    const union = unionRect(nodes);
    return union.height <= window.innerHeight - topbarBottom() - 40 ? 'all' : 'seq';
  }

  function render() {
    if (!root || root.hidden) return;
    const stage = $('.guide-stage', root);
    stage.replaceChildren();
    mode = chooseMode();
    const items = itemsOf(stepIndex);
    subIndex = clamp(subIndex, 0, items.length - 1);
    root.classList.toggle('is-narrow', window.innerWidth < 640);
    const list = mode === 'seq' ? [items[subIndex]] : items;

    shown = list.map(item => {
      const entry = { item, rings: [], badges: [] };
      if (item.preview) {
        entry.preview = buildPreview(item);
        stage.append(entry.preview);
        return entry;
      }
      item.targets.forEach(group => {
        const ring = make('div', 'guide-ring');
        const badge = make('span', 'guide-badge', item.no);
        badge.setAttribute('aria-hidden', 'true');
        entry.rings.push({ ring, selectors: group });
        entry.badges.push(badge);
        stage.append(ring, badge);
      });
      const bubble = make('div', 'guide-bubble');
      bubble.append(make('span', 'guide-num', item.no), make('h3', null, item.title), make('p', null, item.text()));
      entry.bubble = bubble;
      stage.append(bubble);
      return entry;
    });
    fillPanel(items);
    scrollIntoPlace(list);
    layout();
    // 초점: 처음 열 때와 단계가 바뀔 때 '다음' 버튼에 (키보드로 바로 넘길 수 있게)
    $('[data-act="next"]', panel).focus({ preventScroll: true });
  }

  // 스크롤: 대상이 화면 안(헤더 아래)에 들어오게. 헤더 요소는 늘 보이므로 빼고 계산
  function scrollIntoPlace(list) {
    const nodes = list.flatMap(item => (item.targets ?? []).flatMap(groupNodes)).filter(node => !isFixed(node));
    if (!nodes.length) return;
    const headerBottom = topbarBottom();
    let union = unionRect(nodes);
    let top = headerBottom + 44;                                     // 번호 배지가 헤더에 가리지 않을 만큼
    if (mode === 'seq') {
      // 하나씩: 가리킬 묶음 위에 말풍선 자리(말풍선 높이)를 비우고 그 아래에 대상을 둔다
      const item = list[0];
      const anchorNodes = groupNodes(item.targets[item.anchor ?? 0]).filter(node => !isFixed(node));
      if (anchorNodes.length) union = unionRect(anchorNodes);
      const bubble = shown[0]?.bubble;
      if (bubble) {
        bubble.style.width = `${bubbleWidth()}px`;
        top = headerBottom + EDGE + bubble.offsetHeight + GAP + RING_PAD;
      }
      window.scrollTo({ top: Math.max(0, window.scrollY + union.top - top), behavior: 'instant' });
      return;
    }
    if (union.top < top || union.bottom > window.innerHeight - 24) window.scrollTo({ top: Math.max(0, window.scrollY + union.top - top), behavior: 'instant' });
  }
  const bubbleWidth = () => {
    const vw = document.documentElement.clientWidth;
    return Math.min(vw < 640 ? vw - EDGE * 2 : 500, vw - EDGE * 2);
  };

  function fillPanel(items) {
    const step = STEPS[stepIndex];
    $('.guide-count', panel).textContent = `${stepIndex + 1} / ${STEPS.length}`;
    panel.querySelectorAll('.guide-dots i').forEach((dot, index) => dot.classList.toggle('is-on', index <= stepIndex));
    const title = $('#guide-title', panel);
    title.replaceChildren(step.title, make('span', 'guide-marks', items.map(item => circled(item.no)).join(' ')));
    $('#guide-lead', panel).textContent = step.lead;
    const sub = $('.guide-sub', panel);
    sub.hidden = mode !== 'seq';
    if (mode === 'seq') sub.textContent = `${circled(items[subIndex].no)} ${items[subIndex].title} · ${subIndex + 1}/${items.length}`;
    const last = lastView();
    $('.guide-hint', panel).innerHTML = last
      ? '화면을 클릭하면 안내를 마치고 대시보드를 시작합니다. 안내는 오른쪽 위 <kbd>?</kbd> 버튼으로 언제든 다시 볼 수 있습니다.'
      : '화면 아무 곳이나 클릭하면 다음으로 넘어갑니다 · <kbd>←</kbd><kbd>→</kbd> 이동 · <kbd>Esc</kbd> 닫기';
    $('[data-act="skip"]', panel).hidden = last;
    $('[data-act="prev"]', panel).hidden = stepIndex === 0 && (mode === 'all' || subIndex === 0);
    $('[data-act="next"]', panel).textContent = last ? '시작하기' : '다음 →';
  }

  // ===== 미리보기 카드 (④-1 근거 창, ⑥-1 모델 정보 창) =====
  // 실제 창 내용을 복제해 id 를 지우고(중복 방지) 조작할 수 없게 한 뒤 transform 으로 줄인다.
  function stripClone(node) {
    node.querySelectorAll('[id]').forEach(child => child.removeAttribute('id'));
    node.removeAttribute('id');
    node.querySelectorAll('[autofocus]').forEach(child => child.removeAttribute('autofocus'));
    node.querySelectorAll('button, input, select, summary, a, iframe').forEach(child => child.setAttribute('tabindex', '-1'));
    return node;
  }
  function markBadge(container, letter) {                     // 복제 화면 안 구역에 가·나·다 표시
    if (!container) return;
    container.style.position = 'relative';
    const badge = make('span', 'guide-mini-badge', letter);
    badge.style.right = '6px';                                   // 구역 오른쪽 위 (제목 글자를 가리지 않게)
    badge.style.top = '6px';
    container.prepend(badge);
  }

  // 근거 창: 채우는 코드(evidence.js 의 openEvidence)를 그대로 쓰기 위해 창을 열고 바로 닫는다.
  // 같은 작업 안에서 열고 닫아 화면에는 그려지지 않는다. 실패하면 null → 설명 목록만 보인다.
  function cloneEvidence() {
    try {
      if (typeof openEvidence !== 'function' || typeof evidenceDrawer === 'undefined' || evidenceDrawer.open) return null;
      const horizon = ['six', 'day'].find(key => document.getElementById(`evidence-trigger-${key}`)?.disabled === false);
      if (!horizon) return null;
      const focused = document.activeElement;
      openEvidence(horizon, null);
      if (!evidenceDrawer.open) return null;
      const panelClone = stripClone(evidenceDrawer.querySelector('.evidence-panel').cloneNode(true));
      const card = evidenceDrawer.querySelector('.evidence-cutaway-card');
      const cardClone = card && !card.hidden && card.querySelector('iframe')?.getAttribute('src') ? stripClone(card.cloneNode(true)) : null;
      evidenceDrawer.close();
      focused?.focus?.({ preventScroll: true });
      // 근거 창 모양(.evidence-drawer 아래 규칙)을 그대로 받도록 같은 이름의 틀에 넣는다
      const wrap = make('div', 'evidence-drawer guide-mini-row');
      Object.assign(wrap.style, { position: 'relative', inset: 'auto', display: 'flex', width: 'auto', height: 'auto', overflow: 'visible', background: 'transparent' });
      if (cardClone) {
        cardClone.dataset.ready = 'true';
        cardClone.hidden = false;
        cardClone.style.width = '470px';
        cardClone.style.animation = 'none';
        markBadge(cardClone, '다');
        wrap.append(cardClone);
      }
      Object.assign(panelClone.style, { width: '420px', overflow: 'hidden', border: '1px solid var(--line)' });
      markBadge(panelClone.querySelector('[aria-labelledby="evidence-parts-title"]:not([hidden])'), '가');
      markBadge(panelClone.querySelector('[aria-labelledby="evidence-factors-title"]'), '나');
      wrap.append(panelClone);
      return { node: wrap, width: (cardClone ? 470 + 12 : 0) + 420 };
    } catch {
      return null;
    }
  }

  // 모델 정보 창: 처음 그릴 때 이미 채워져 있으므로(model-info.js, mlops-panel.js) 복제만 한다
  function cloneModel() {
    const dialog = document.getElementById('model-dialog');
    if (!dialog) return null;
    const wrap = make('div', dialog.className);
    Object.assign(wrap.style, { width: '720px', maxHeight: 'none', margin: '0', overflow: 'hidden' });
    [...dialog.children].forEach(child => wrap.append(stripClone(child.cloneNode(true))));
    markBadge(wrap.querySelector('[aria-labelledby="model-now-title"]'), '가');
    markBadge(wrap.querySelector('[aria-labelledby="model-rules-title"]'), '나');
    return { node: wrap, width: 720 };
  }

  function buildPreview(item) {
    const card = make('section', 'guide-preview');
    card.setAttribute('aria-label', `${item.no} ${item.title}`);
    const head = make('header', 'guide-preview-head');
    head.append(make('span', 'guide-num', item.no), make('h3', null, item.title), make('span', null, item.sub));
    const body = make('div', 'guide-preview-body');
    const mini = make('div', 'guide-mini');
    mini.setAttribute('aria-hidden', 'true');
    mini.inert = true;
    const clone = item.preview === 'evidence' ? cloneEvidence() : cloneModel();
    if (clone) {
      const inner = make('div', 'guide-mini-inner');
      inner.style.width = `${clone.width}px`;
      inner.append(clone.node);
      mini.append(inner);
      mini.dataset.natural = String(clone.width);
    } else mini.hidden = true;
    const points = make('ul', 'guide-points');
    item.points().forEach(([letter, title, text]) => {
      const row = make('li');
      row.append(make('span', 'guide-letter', letter), make('b', null, title), make('span', null, text));
      points.append(row);
    });
    if (item.note) {
      const row = make('li');
      row.append(make('span'), make('span', null, item.note));
      points.append(row);
    }
    body.append(mini, points);
    card.append(head, body);
    return card;
  }

  // 미리보기 크기 맞추기: 너비 width 안에서 복제 화면을 줄이고, 높이는 maxHeight 를 넘지 않게
  function sizePreview(card, width, maxHeight) {
    card.style.width = `${width}px`;
    card.style.maxHeight = `${maxHeight}px`;
    const mini = $('.guide-mini', card);
    const inner = $('.guide-mini-inner', card);
    const stacked = width < 640;                                  // 좁으면 설명을 복제 화면 아래로
    card.classList.toggle('is-stacked', stacked);
    if (!inner) return;
    const tooSmall = width < 420 || maxHeight < 300;              // 너무 작으면 복제 화면은 숨기고 설명만
    mini.hidden = tooSmall;
    if (tooSmall) return;
    const miniWidth = stacked ? width - 36 : width - 36 - 14 - 230;
    const scale = miniWidth / Number(mini.dataset.natural);
    inner.style.transform = `scale(${scale})`;
    const naturalHeight = inner.offsetHeight * scale;             // transform 은 offsetHeight 에 반영되지 않으므로 곱한다
    mini.style.width = `${miniWidth}px`;
    mini.style.height = '0px';
    const others = card.offsetHeight;                             // 복제 화면을 뺀 나머지 높이
    const room = stacked ? maxHeight - others - 10 : maxHeight - (others - $('.guide-points', card).offsetHeight) - 4;
    mini.style.height = `${Math.max(110, Math.min(naturalHeight, room))}px`;
  }

  // ===== 위치 계산 =====
  function schedule() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(layout);
  }
  function onResize() {
    seqSteps.clear();   // 창 크기가 바뀌면 겹침을 다시 판단
    // 한꺼번에/하나씩이 바뀌어야 하면 다시 그리고, 아니면 위치만
    if (chooseMode() !== mode) render();
    else schedule();
  }

  function layout() {
    if (!root || root.hidden) return;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const view = box(0, 0, vw, vh);
    const narrow = vw < 640;
    const headerBottom = topbarBottom();

    // 1) 대상 테두리·번호·구멍
    const holes = [];
    const ringRects = [];                                          // 장애물: 모든 대상 영역 (항목 번호와 함께)
    shown.forEach(entry => {
      entry.anchorRect = null;
      entry.rings.forEach(({ ring, selectors }, index) => {
        let nodes = groupNodes(selectors);
        // 스크롤로 고정 헤더 밑에 완전히 들어간 대상은 빼고(헤더 위에 테두리가 비치지 않게), 걸친 대상은 헤더 아래부터 그린다
        nodes = nodes.filter(node => isFixed(node) || node.getBoundingClientRect().bottom > headerBottom);
        const badge = entry.badges[index];
        ring.hidden = badge.hidden = !nodes.length;
        if (!nodes.length) return;
        let rect = pad(unionRect(nodes), RING_PAD);
        if (!nodes.some(isFixed) && rect.top < headerBottom) rect = box(rect.left, headerBottom + 2, rect.width, rect.bottom - headerBottom - 2);
        Object.assign(ring.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
        // 번호: 대상 왼쪽 위. 헤더 요소는 화면 맨 위라 왼쪽 아래에 붙인다
        const badgeTop = nodes.every(isFixed) ? rect.bottom - 15 : rect.top - 13;
        Object.assign(badge.style, { left: `${rect.left - 13}px`, top: `${badgeTop}px` });
        holes.push(rect);
        ringRects.push({ rect, owner: entry });
        if (index === (entry.item.anchor ?? 0) || !entry.anchorRect) entry.anchorRect = rect;
      });
    });
    $('.guide-holes', root).innerHTML = holes.map(r => `<rect x="${r.left}" y="${r.top}" width="${r.width}" height="${r.height}" rx="8" fill="black"/>`).join('');

    // 2) 아래 조작 패널: 넓은 화면은 왼쪽/오른쪽 아래 중 대상과 덜 겹치는 쪽, 좁은 화면은 아래 꽉 차게
    const panelWidth = narrow ? vw : clamp(vw * 0.4, 560, 720);
    panel.style.width = `${panelWidth}px`;
    const panelHeight = panel.offsetHeight;
    let panelRect;
    if (narrow) panelRect = box(0, vh - panelHeight, vw, panelHeight);
    else {
      const gutter = clamp(vw * 0.034, 16, 66);
      const options = [box(gutter, vh - panelHeight - 16, panelWidth, panelHeight), box(vw - panelWidth - gutter, vh - panelHeight - 16, panelWidth, panelHeight)];
      panelRect = options.map(rect => ({ rect, score: ringRects.reduce((sum, r) => sum + overlap(rect, r.rect), 0) }))
        .sort((a, b) => a.score - b.score)[0].rect;
    }
    Object.assign(panel.style, { left: `${panelRect.left}px`, top: `${panelRect.top}px` });
    const blocks = [{ rect: panelRect, weight: 4 }];               // 말풍선이 피할 영역 (가중치)

    // 3) 말풍선: 헤더 대상 말풍선 → 미리보기 → 나머지 말풍선 순서로 자리를 잡는다
    const bubbleEntries = shown.filter(entry => entry.bubble);
    const headerFirst = [...bubbleEntries.filter(e => e.anchorRect && e.anchorRect.top < headerBottom), ...shown.filter(e => e.preview), ...bubbleEntries.filter(e => !(e.anchorRect && e.anchorRect.top < headerBottom))];
    headerFirst.forEach(entry => {
      if (entry.preview) placePreview(entry, { vw, vh, view, headerBottom, panelRect, ringRects, blocks, narrow });
      else placeBubble(entry, { vw, vh, view, headerBottom, ringRects, blocks, narrow });
    });
    // 4) 한꺼번에 모드에서 말풍선·미리보기끼리 겹치면(글이 가려짐) 이 단계는 하나씩 모드로 다시 그린다
    if (mode === 'all') {
      const placed = blocks.filter(b => b.bubble || b.preview).map(b => b.rect);
      const clash = placed.some((a, i) => placed.slice(i + 1).some(b => overlap(a, b) > 0));
      if (clash) { seqSteps.add(stepIndex); render(); }
    }
  }

  function placePreview(entry, { vw, vh, view, headerBottom, panelRect, ringRects, blocks, narrow }) {
    const card = entry.preview;
    const top0 = headerBottom + 12;
    if (mode === 'seq' || narrow) {                                // 하나씩: 헤더와 패널 사이 가운데
      const width = Math.min(vw - 16, 760);
      const room = panelRect.top - 10 - top0;
      sizePreview(card, width, room);
      const height = card.offsetHeight;
      const rect = box((vw - width) / 2, top0 + Math.max(0, (room - height) / 2), width, height);
      Object.assign(card.style, { left: `${rect.left}px`, top: `${rect.top}px` });
      blocks.push({ rect, weight: 4, preview: true });
      return;
    }
    const width = clamp(vw * 0.4, 600, 780);
    const gutter = clamp(vw * 0.034, 16, 66);
    const placed = blocks.filter(b => b.bubble).map(b => b.rect.bottom);
    const tops = [top0, ...placed.map(bottom => bottom + 12)];
    const lefts = [gutter, vw - width - gutter, (vw - width) / 2];
    let best = null;
    tops.forEach(top => lefts.forEach((left, order) => {
      // 패널과 같은 세로 줄이면 패널 위까지만, 아니면 화면 아래까지
      const sameColumn = left < panelRect.right && left + width > panelRect.left;
      const maxHeight = (sameColumn ? panelRect.top - 12 : vh - EDGE) - top;
      if (maxHeight < 260) return;
      sizePreview(card, width, maxHeight);
      const rect = box(left, top, width, card.offsetHeight);
      const score = ringRects.reduce((sum, r) => sum + overlap(rect, r.rect), 0) * 2
        + blocks.reduce((sum, b) => sum + overlap(rect, b.rect) * b.weight, 0)
        + outside(rect, view) * 10 - rect.height * 40 + order;     // 겹침이 같으면 더 크게 보이는 자리
      if (!best || score < best.score) best = { score, left, top, maxHeight };
    }));
    if (!best) best = { left: (vw - width) / 2, top: top0, maxHeight: vh - top0 - EDGE };
    sizePreview(card, width, best.maxHeight);
    const rect = box(best.left, best.top, width, card.offsetHeight);
    Object.assign(card.style, { left: `${rect.left}px`, top: `${rect.top}px` });
    blocks.push({ rect, weight: 4, preview: true });
  }

  function placeBubble(entry, { vw, vh, view, headerBottom, ringRects, blocks, narrow }) {
    const bubble = entry.bubble;
    const anchor = entry.anchorRect;
    if (!anchor) { bubble.hidden = true; return; }
    bubble.hidden = false;
    const width = bubbleWidth();
    bubble.style.width = `${width}px`;
    const height = bubble.offsetHeight;
    const cx = (anchor.left + anchor.right) / 2;
    const cy = (anchor.top + anchor.bottom) / 2;
    const xs = [anchor.left, cx - width / 2, anchor.right - width].map(x => clamp(x, EDGE, vw - width - EDGE));
    const ys = [anchor.top, cy - height / 2].map(y => clamp(y, headerBottom + EDGE, vh - height - EDGE));
    const candidates = [
      ...xs.map(x => ({ side: 'below', left: x, top: anchor.bottom + GAP })),
      ...xs.map(x => ({ side: 'above', left: x, top: anchor.top - GAP - height })),
      ...ys.map(y => ({ side: 'right', left: anchor.right + GAP, top: y })),
      ...ys.map(y => ({ side: 'left', left: anchor.left - GAP - width, top: y })),
      // 대상이 커서 둘레에 자리가 없으면 대상 안쪽 위에 겹쳐 놓는다 (시안 ① 처럼)
      { side: 'inside', left: clamp(anchor.left + 24, EDGE, vw - width - EDGE), top: clamp(anchor.top + 36, headerBottom + EDGE, vh - height - EDGE) },
    ];
    let best = null;
    candidates.forEach((option, order) => {
      const rect = box(option.left, option.top, width, height);
      const score = ringRects.reduce((sum, r) => sum + overlap(rect, r.rect) * (r.owner === entry ? 1.5 : 1), 0)
        + blocks.reduce((sum, b) => sum + overlap(rect, b.rect) * b.weight, 0)
        + outside(rect, view) * 20
        + overlap(rect, box(0, 0, vw, headerBottom)) * 3          // 헤더를 가리지 않게
        + (option.side === 'inside' ? 2000 : 0) + order;           // 같으면 아래 → 위 → 오른쪽 → 왼쪽 순서
      if (!best || score < best.score) best = { ...option, rect, score };
    });
    Object.assign(bubble.style, { left: `${best.rect.left}px`, top: `${best.rect.top}px` });
    // 꼬리: 말풍선과 대상이 겹치는 구간 안쪽을 가리킨다
    bubble.dataset.side = best.side === 'inside' ? '' : best.side;
    if (best.side === 'below' || best.side === 'above') {
      const from = Math.max(anchor.left, best.rect.left), to = Math.min(anchor.right, best.rect.right);
      const point = to - from > 120 ? from + 40 : (from + to) / 2;
      bubble.style.setProperty('--tail', `${clamp(point - best.rect.left - 7, 14, width - 28)}px`);
      if (to <= from) bubble.dataset.side = '';
    } else if (best.side === 'left' || best.side === 'right') {
      const from = Math.max(anchor.top, best.rect.top), to = Math.min(anchor.bottom, best.rect.bottom);
      const point = to - from > 120 ? from + 30 : (from + to) / 2;
      bubble.style.setProperty('--tail', `${clamp(point - best.rect.top - 7, 12, height - 26)}px`);
      if (to <= from) bubble.dataset.side = '';
    }
    blocks.push({ rect: best.rect, weight: 6, bubble: true });
  }

  // ===== 헤더 ? 버튼과 첫 접속 자동 표시 =====
  function addHelpButton() {
    if ($('#guide-open')) return;
    const host = $('.header-data-status');
    if (!host) return;
    const button = make('button', 'header-model-button guide-open', '?');
    button.id = 'guide-open';
    button.type = 'button';
    button.setAttribute('aria-label', '화면 안내 다시 보기');
    button.setAttribute('aria-haspopup', 'dialog');
    button.title = '화면 안내 다시 보기';
    button.addEventListener('click', () => open());
    const theme = $('[data-theme-toggle]', host);
    if (theme) theme.after(button); else host.append(button);     // 해/달 단추 오른쪽 (헤더 맨 끝)
  }

  // 대시보드가 첫 그리기를 마칠 때까지 기다린다 (bootstrap.js 의 init() 이 window.wafersBoard 를 만든다)
  function whenReady() {
    return new Promise(resolve => {
      const started = Date.now();
      const check = () => {
        const ready = window.wafersBoard && document.getElementById('module-grid')?.children.length;
        if (ready || Date.now() - started > 15000) requestAnimationFrame(() => requestAnimationFrame(resolve));
        else setTimeout(check, 100);
      };
      check();
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    addHelpButton();
    window.wafersGuide = { open: () => open(), close };            // 시험·다른 화면에서 열 때
    await whenReady();
    addHelpButton();                                               // 헤더가 다시 그려졌을 경우 대비
    const force = new URLSearchParams(location.search).get('guide');
    if (force === 'off') return;
    if (force === '1' || (!readHidden() && !seenThisLogin())) open({ auto: true });
  });
})();
