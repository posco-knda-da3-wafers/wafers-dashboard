// [기능별 ⓘ 설명 말풍선] 카드 제목 옆 ⓘ 를 누르거나(터치·키보드 포함) 마우스를 올리면 "이 숫자·색을 어떻게 읽나"를 보여 준다.
// 시안: mockups/tooltips/tooltip-1-board.png, tooltip-2-trend.png
// - 문구는 js/help-texts.js(WAFERS_HELP_TEXTS) 한 곳에만 있다. 이 파일은 아이콘 자리와 동작만 맡는다.
// - 한 번에 하나만 열린다. 마우스 올림은 잠깐 열리고(벗어나면 닫힘), 누르면 고정된다. 바깥 누르기·Esc·다른 ⓘ 누르기로 닫힌다.
// - 화면 안내 오버레이(guide-overlay.js)가 열려 있는 동안에는 열지 않는다 (오버레이가 뒤 화면을 inert 로 막고, 열릴 때 말풍선을 닫는다).
// - 다른 화면 코드가 제목 글자를 다시 쓰면(textContent) 아이콘이 지워지므로, 화면 변화를 지켜보다가 빠진 아이콘을 다시 붙인다.
// - 근거 창처럼 showModal() 로 열린 창 안의 ⓘ 는 말풍선을 그 창 안으로 옮겨 맨 위(top layer)에 띄운다.
// 지우는 법: 이 파일 + js/help-texts.js + css/help-tips.css 와 index.html 의 세 줄 삭제. 다른 파일은 고치지 않았다.
// 일반 script(전역 범위 공유)라 모든 이름을 IIFE 안에 둔다. 다른 화면 파일의 값은 읽지도 바꾸지도 않는다.
'use strict';
(() => {
  // ===== ⓘ 를 붙일 자리 =====
  // 이름: [붙일 요소 선택자, 'in'(요소 안 맨 끝) | 'after'(요소 바로 뒤), 크기(''=18px | 'sm'=15px), 먼저 열 방향('down'|'up'), 말풍선 너비]
  // 선택자를 배열로 주면 앞에서부터 보이는 요소를 찾는다 (좁은 화면에서 자리가 바뀌는 경우)
  const PLACES = {
    equipment: ['#equipment-title', 'in', '', 'up', 400],
    filter:    ['.priority-count', 'after', 'sm', 'down', 380],
    brief:     ['#risk-brief-title', 'in', '', 'up', 420],
    advice:    ['.risk-brief-advice h3', 'in', 'sm', 'down', 380],
    trend:     [['#trend-chart-title', '#trend-title'], 'in', '', 'down', 410],   // 좁은 화면: 그래프 카드 제목('최근 12시간 위험 추이') / 넓은 화면: 카드 제목
    six:       ['.series-six dt', 'in', 'sm', 'down', 360],
    day:       ['.series-day dt', 'in', 'sm', 'down', 360],
    state:     ['#state-six', 'in', 'sm', 'down', 400],
    factors:   ['#evidence-factors-title', 'in', 'sm', 'down', 380],
    ack:       ['#alarm-ack-pending', 'after', 'sm', 'down', 360],
    history:   ['#history-title', 'in', '', 'up', 400],
    standby:   ['#limit-standby', 'in', 'sm', 'up', 360],
    replay:    ['.replay-bar', 'in', 'sm', 'down', 360],
    model:     ['#model-open', 'after', 'sm', 'down', 360],
  };
  const GAP = 11;            // 아이콘과 말풍선 사이
  const EDGE = 12;           // 화면 가장자리 여백
  const ARROW_X = 34;        // 말풍선 왼쪽 끝에서 꼬리까지 (시안과 같게)
  const TIP_SCALE = 1.2;     // 큰 화면 발표용으로 키운 글자 비율 (help-tips.css 의 글자 크기와 맞춤 · 2026-12-11)
  const HOVER_CLOSE_MS = 140;   // 마우스가 아이콘→말풍선으로 옮겨 가는 사이 닫히지 않게 기다리는 시간
  const SWATCH = { 우선: 'priority', 관찰: 'watch', 정상: 'normal', 대기: 'idle' };   // {칸:우선} → 상태 색

  const texts = () => window.WAFERS_HELP_TEXTS || {};
  const supportsPopover = typeof HTMLElement.prototype.showPopover === 'function';
  let tip = null;            // 말풍선 요소 (하나만 만들어 돌려 쓴다)
  let current = null;        // 지금 열린 말풍선의 아이콘
  let pinned = false;        // 눌러서 고정했는지 (마우스 올림만으로 열린 건 false)
  let closeTimer = 0;
  let frame = 0;

  const guideOpen = () => Boolean(document.querySelector('.guide-overlay:not([hidden])'));
  const inGuide = node => Boolean(node.closest('.guide-overlay'));   // 안내 오버레이의 복제 미리보기 안
  const visible = node => node.isConnected && node.getClientRects().length > 0;

  // ===== 문구 → HTML (먼저 글자를 모두 이스케이프한 뒤 정해진 꾸밈만 바꾼다) =====
  function format(text) {
    const safe = String(text ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    return safe
      .replace(/\*\*(.+?)\*\*/g, '<em>$1</em>')                                            // **굵게**
      .replace(/\{빨강:(.+?)\}/g, '<em class="help-up">$1</em>')                             // 위험 증가 색
      .replace(/\{초록:(.+?)\}/g, '<em class="help-down">$1</em>')                           // 위험 감소 색
      .replace(/\{칸:(우선|관찰|정상|대기)\}/g, (m, name) => `<i class="help-sw is-${SWATCH[name]}" aria-hidden="true"></i>`);
  }

  // 말풍선 안쪽: 제목줄 + 최대 3줄 (무엇 / 읽는 법 / 누르면)
  function fill(name) {
    const t = texts()[name];
    if (!t) return false;
    const rows = [];
    if (t.what) rows.push(['무엇', t.what, '']);
    if (t.read) rows.push(['읽는 법', t.read, 'is-read']);   // 핵심 줄 (주황 강조)
    if (t.act) rows.push(['누르면', t.act, '']);
    if (Array.isArray(t.extra)) rows.push([t.extra[0], t.extra[1], '']);
    tip.innerHTML = `<div class="help-tip-head"><b>${format(t.title)}</b>${t.sub ? `<small>${format(t.sub)}</small>` : ''}</div>`
      + rows.slice(0, 3).map(([key, body, cls]) => `<p class="${cls}"><span class="help-tip-key">${format(key)}</span><span>${format(body)}</span></p>`).join('');
    return true;
  }

  // ===== 아이콘 붙이기 =====
  function findHost(selector) {
    if (Array.isArray(selector)) {
      // 후보 중 지금 보이는 첫 요소 (없으면 마지막 후보의 요소)
      const candidates = selector.map(one => findHost(one)).filter(Boolean);
      return candidates.find(node => !node.closest('[hidden]')) || candidates.at(-1) || null;
    }
    return [...document.querySelectorAll(selector)].find(node => !inGuide(node)) || null;
  }

  // 접근성: 제목 안에 ⓘ 단추가 들어가면 aria-labelledby 로 이름을 받는 구역 이름에 '… 설명'이 섞인다
  // (예: '설비 상태판 설비 상태판 설명'). 그런 구역은 단추를 뺀 제목 글자를 aria-label 로 쓴다.
  function labelText(node) {
    if (!node) return '';
    const copy = node.cloneNode(true);
    copy.querySelectorAll('.help-i').forEach(icon => icon.remove());
    return copy.textContent.replace(/\s+/g, ' ').trim();
  }
  function fixLabels() {
    document.querySelectorAll('[aria-labelledby], [data-help-labelledby]').forEach(el => {
      if (inGuide(el)) return;
      // 다른 코드가 aria-labelledby 를 새로 정하면(좁은 화면 전환 등) 그 값을 기준으로 다시 계산한다
      const ids = (el.getAttribute('aria-labelledby') || el.dataset.helpLabelledby || '').split(/\s+/).filter(Boolean);
      const hosts = ids.map(id => document.getElementById(id));
      if (!hosts.some(host => host?.querySelector(':scope > .help-i'))) {
        if (el.dataset.helpLabelledby && !el.hasAttribute('aria-labelledby')) el.setAttribute('aria-label', hosts.map(labelText).join(' ').trim());
        return;
      }
      el.dataset.helpLabelledby = ids.join(' ');
      el.removeAttribute('aria-labelledby');
      const text = hosts.map(labelText).join(' ').trim();
      if (el.getAttribute('aria-label') !== text) el.setAttribute('aria-label', text);
    });
  }
  function hasIcon(host, where, name) {
    const node = where === 'after' ? host.nextElementSibling : host.lastElementChild;
    return Boolean(node?.matches?.(`.help-i[data-help="${name}"]`));
  }
  function makeIcon(name, size) {
    const icon = document.createElement('button');
    icon.type = 'button';
    icon.className = `help-i${size ? ` is-${size}` : ''}`;
    icon.dataset.help = name;
    icon.setAttribute('aria-label', `${texts()[name]?.title ?? ''} 설명`);
    icon.setAttribute('aria-expanded', 'false');
    icon.setAttribute('aria-controls', 'help-tip');
    return icon;
  }
  function ensureIcons() {
    frame = 0;
    for (const [name, [selector, where, size]] of Object.entries(PLACES)) {
      if (!texts()[name]) continue;                       // 문구가 없으면 아이콘도 없다
      const host = findHost(selector);
      if (!host || hasIcon(host, where, name)) continue;
      // 같은 이름의 예전 아이콘이 다른 자리에 남아 있으면 치운다 (요소가 다시 그려진 경우)
      document.querySelectorAll(`.help-i[data-help="${name}"]`).forEach(old => { if (!inGuide(old)) old.remove(); });
      const icon = makeIcon(name, size);
      if (where === 'after') host.after(icon); else host.append(icon);
    }
    fixLabels();
    // 열린 말풍선의 아이콘이 사라졌거나 숨겨졌거나 안내 오버레이가 열렸으면 닫는다
    if (current && (!visible(current) || guideOpen())) close({ restoreFocus: false });
  }
  const scheduleEnsure = () => { if (!frame) frame = requestAnimationFrame(ensureIcons); };

  // ===== 말풍선 =====
  function buildTip() {
    tip = document.createElement('div');
    tip.id = 'help-tip';
    tip.className = 'help-tip';
    tip.setAttribute('role', 'tooltip');
    if (supportsPopover) tip.popover = 'manual'; else tip.hidden = true;
    // 말풍선 위에 마우스가 있으면 닫지 않는다 (글을 끝까지 읽을 수 있게)
    tip.addEventListener('pointerenter', () => clearTimeout(closeTimer));
    tip.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse' && !pinned) closeSoon(); });
    document.body.append(tip);
  }

  function showTip(container) {
    if (tip.parentElement !== container) {                        // 창(dialog) 안 아이콘이면 말풍선도 그 창 안으로
      if (supportsPopover && tip.matches(':popover-open')) tip.hidePopover();
      container.append(tip);
    }
    if (supportsPopover) { if (!tip.matches(':popover-open')) tip.showPopover(); }
    else tip.hidden = false;
  }
  function hideTip() {
    if (!tip) return;
    if (supportsPopover) { if (tip.matches(':popover-open')) tip.hidePopover(); }
    else tip.hidden = true;
  }

  function open(icon, pin) {
    if (guideOpen() || inGuide(icon)) return;
    clearTimeout(closeTimer);
    if (!tip) buildTip();
    const name = icon.dataset.help;
    if (current !== icon) {
      if (current) markIcon(current, false);
      if (!fill(name)) return;
      current = icon;
      pinned = Boolean(pin);                                    // 새 아이콘: 이번 방식(누름/올림)을 따른다
    } else if (pin) pinned = true;                              // 같은 아이콘: 올림으로 열린 걸 누르면 고정
    markIcon(icon, true);
    const width = Math.round((PLACES[name]?.[4] ?? 380) * TIP_SCALE);   // 글자를 키운 만큼 너비도 넓힘 (용어 정리 32)
    tip.style.setProperty('--help-w', `${width}px`);
    showTip(icon.closest('dialog[open]') || document.body);
    place();
    window.addEventListener('scroll', onMove, { passive: true, capture: true });
    window.addEventListener('resize', onMove);
  }

  function close({ restoreFocus = false } = {}) {
    clearTimeout(closeTimer);
    hideTip();
    if (current) {
      markIcon(current, false);
      if (restoreFocus && visible(current)) current.focus({ preventScroll: true });
    }
    current = null;
    pinned = false;
    window.removeEventListener('scroll', onMove, { capture: true });
    window.removeEventListener('resize', onMove);
  }
  const closeSoon = () => { clearTimeout(closeTimer); closeTimer = setTimeout(() => { if (!pinned) close(); }, HOVER_CLOSE_MS); };

  function markIcon(icon, on) {
    icon.classList.toggle('is-open', on);
    icon.setAttribute('aria-expanded', String(on));
  }

  // 위치: 먼저 정한 방향(아래/위)에 들어가면 그쪽, 아니면 반대쪽, 둘 다 모자라면 넓은 쪽. 가로는 화면 안으로 밀어 넣는다.
  function place() {
    if (!current || !tip) return;
    if (!visible(current)) { close(); return; }
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const r = current.getBoundingClientRect();
    const inHeader = Boolean(current.closest('.topbar'));
    const inDialog = Boolean(current.closest('dialog'));
    // 고정 헤더 아래부터가 본문 칸이다 (헤더·창 안 아이콘은 화면 맨 위부터)
    const top = inHeader || inDialog ? EDGE : Math.max(EDGE, (document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0) + 6);
    const width = Math.min(Number.parseFloat(tip.style.getPropertyValue('--help-w')) || 380, vw - EDGE * 2);
    tip.style.width = `${width}px`;
    const h = tip.offsetHeight;
    const roomDown = vh - EDGE - (r.bottom + GAP);
    const roomUp = r.top - GAP - top;
    const prefer = PLACES[current.dataset.help]?.[3] ?? 'down';
    let side = prefer;
    if (side === 'down' && roomDown < h && roomUp >= h) side = 'up';
    else if (side === 'up' && roomUp < h && roomDown >= h) side = 'down';
    else if (roomDown < h && roomUp < h) side = roomDown >= roomUp ? 'down' : 'up';
    const cx = r.left + r.width / 2;
    let x = cx - ARROW_X;
    x = Math.max(EDGE, Math.min(x, vw - EDGE - width));                 // 화면 밖으로 나가지 않게
    let y = side === 'down' ? r.bottom + GAP : r.top - GAP - h;
    y = Math.max(EDGE, Math.min(y, vh - EDGE - h));
    tip.dataset.side = side;
    tip.style.left = `${Math.round(x)}px`;
    tip.style.top = `${Math.round(y)}px`;
    tip.style.setProperty('--help-ax', `${Math.round(Math.max(10, Math.min(cx - x - 6, width - 22)))}px`);   // 꼬리를 아이콘 가운데로
  }
  const onMove = () => requestAnimationFrame(place);

  // ===== 이벤트 (문서 한 곳에서 받는다) =====
  document.addEventListener('click', event => {
    const icon = event.target.closest?.('.help-i');
    if (icon && !inGuide(icon)) {
      event.preventDefault();
      event.stopPropagation();                                  // 카드·창의 다른 클릭 동작으로 번지지 않게
      if (current === icon && pinned) close();
      else open(icon, true);                                    // 누르면 고정 (다른 ⓘ 가 열려 있으면 그쪽은 닫힌다)
      return;
    }
    if (current && !tip?.contains(event.target)) close();       // 바깥 누르기
  }, true);

  // 마우스 올림 (터치·펜은 누르기로만 연다)
  document.addEventListener('pointerover', event => {
    if (event.pointerType !== 'mouse') return;
    const icon = event.target.closest?.('.help-i');
    if (!icon || inGuide(icon)) return;
    if (pinned && current !== icon) return;                     // 고정된 말풍선이 있으면 마우스로 바꾸지 않는다
    open(icon, false);
  });
  document.addEventListener('pointerout', event => {
    if (event.pointerType !== 'mouse' || pinned || !current) return;
    const icon = event.target.closest?.('.help-i');
    if (icon !== current) return;
    if (tip?.contains(event.relatedTarget)) return;
    closeSoon();
  });

  // 키보드 포커스 (Tab 으로 왔을 때만. 마우스로 누른 포커스는 click 이 처리)
  document.addEventListener('focusin', event => {
    const icon = event.target.closest?.('.help-i');
    if (icon && !inGuide(icon) && icon.matches(':focus-visible') && !(pinned && current !== icon)) open(icon, false);
  });
  document.addEventListener('focusout', event => {
    if (current && event.target === current && !pinned) close();
  });

  // Esc: 말풍선만 닫는다 (근거 창 같은 창이 같이 닫히지 않게 먼저 가로챈다)
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !current) return;
    event.preventDefault();
    event.stopPropagation();
    close({ restoreFocus: pinned || document.activeElement === current });
  }, true);

  // 안내 오버레이 ? 버튼: 열기 전에 말풍선을 닫는다
  document.addEventListener('pointerdown', event => { if (event.target.closest?.('#guide-open')) close(); }, true);

  // ===== 시작 =====
  function start() {
    if (!tip) buildTip();   // 단추의 aria-controls="help-tip" 이 처음부터 있는 요소를 가리키게 미리 만든다 (숨김 상태)
    ensureIcons();
    // 다른 화면 코드가 다시 그리면 빠진 아이콘을 붙이고, 창이 닫히거나 숨겨지면 말풍선을 닫는다
    new MutationObserver(scheduleEnsure).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'open', 'aria-labelledby'] });
    window.wafersHelp = { close, open: name => { const icon = document.querySelector(`.help-i[data-help="${name}"]`); if (icon) open(icon, true); } };   // 시험용
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
