// 시작: 로그인 표시, init()(이벤트 연결·첫 그리기), 서버 데이터를 기다린 뒤 시작. 화면 파일 중 맨 마지막에 읽는다.
// 일반 script(전역 범위 공유): 최상위 이름이 다른 파일과 겹치면 안 된다. 로드 순서는 index.html 참고.
'use strict';

// ===== 예시 로그인 상태와 로그아웃 =====
// 로그인 화면이 sessionStorage 에 남긴 예시 계정을 읽는다 (없으면 운영팀 예시 계정)
const session = readSession();
const roleNames = { operations: '운영팀', maintenance: '설비팀' };

// ===== 시작 처리: 서버 조회 연결 층이 demo·demoFactors 를 서버 값으로 바꾼 뒤 한 번 실행한다 =====
function init() {
  byId('model-open').addEventListener('click', () => {
    if (modelDialog.open) return;
    lockPageScroll();
    modelDialog.showModal();
  });
  byId('model-close').addEventListener('click', () => modelDialog.close());
  modelDialog.addEventListener('click', event => {
    if (event.target !== modelDialog) return;
    const box = modelDialog.getBoundingClientRect();
    // 창 테두리 안쪽 여백 클릭은 무시하고, 바깥 배경 클릭일 때만 닫는다
    const outside = event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
    if (outside) modelDialog.close();
  });
  modelDialog.addEventListener('close', () => {
    unlockPageScroll();
    byId('model-open').focus({ preventScroll: true });
  });

  renderSnapshot();
  demo.modules.forEach(restoreWorkOrderStatus);   // 브라우저에 남은 작업지시 상태 반영
  renderModelInfo();
  renderModelPerf();
  renderBoard();
  // 로그인 직후엔 전체·펼침, 같은 로그인에서 새로고침하면 마지막으로 고른 필터·펼침 상태
  const filterView = loadFilterView();
  setFilter(filterButtons.has(filterView.status) ? filterView.status : 'total', false);
  filterPanel.hidden = !filterView.open;
  filterToggle.setAttribute('aria-expanded', String(filterView.open));
  arrangeDashboard();

  window.wafersBoard = { refresh: refreshBoard };
  compactDashboard.addEventListener('change', arrangeDashboard);
  historyAdd.addEventListener('click', () => setHistoryFormOpen(historyForm.hidden));
  historyDateButton.addEventListener('click', () => setHistoryCalendarOpen(historyCalendar.hidden));
  byId('history-calendar-prev').addEventListener('click', () => shiftHistoryMonth(-1));
  byId('history-calendar-next').addEventListener('click', () => shiftHistoryMonth(1));
  historyCalendarDays.addEventListener('click', event => {
    const day = event.target.closest('[data-date]');
    if (!day) return;
    setHistoryDate(day.dataset.date);
    rememberHistoryDraft();
    setHistoryCalendarOpen(false);
    historyDateButton.focus({ preventScroll: true });
  });
  historyDateControls.addEventListener('keydown', event => {
    if (historyCalendar.hidden) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      setHistoryCalendarOpen(false);
      historyDateButton.focus({ preventScroll: true });
      return;
    }
    const offset = calendarDayOffsets.get(event.key);
    const day = event.target.closest('[data-date]');
    if (offset === undefined || !day) return;
    event.preventDefault();
    calendarCursor = new Date(`${day.dataset.date}T00:00:00Z`);
    calendarCursor.setUTCDate(calendarCursor.getUTCDate() + offset);
    renderHistoryCalendar(true);
  });
  document.addEventListener('pointerdown', event => {
    if (!historyCalendar.hidden && !historyDateControls.contains(event.target)) setHistoryCalendarOpen(false);
  });
  historyDateControls.addEventListener('focusout', event => {
    if (!historyCalendar.hidden && event.relatedTarget && !historyDateControls.contains(event.relatedTarget)) setHistoryCalendarOpen(false);
  });
  byId('history-cancel').addEventListener('click', () => {
    historyDrafts.delete(selected?.id);
    setHistoryFormOpen(false);
    historyAdd.focus();
  });
  historyForm.elements.log_type.addEventListener('change', event => {
    if (event.target.value === 'done') historyForm.elements.maint_status.value = 'done';
  });
  historyForm.addEventListener('input', rememberHistoryDraft);
  historyForm.addEventListener('submit', submitHistory);
  window.addEventListener('storage', event => {
    if (!selected || event.storageArea !== localStorage || (event.key && !event.key.startsWith(historyPrefix(selected.id)))) return;
    clearMarker();
    renderHistory();
  });
  byId('alarm-ack-button').addEventListener('click', () => setAlarmAck(true));
  byId('alarm-ack-undo').addEventListener('click', () => setAlarmAck(false));
  filterToggle.addEventListener('click', () => {
    const expanded = filterPanel.hidden;
    filterPanel.hidden = !expanded;
    filterToggle.setAttribute('aria-expanded', String(expanded));
    saveFilterView({ open: expanded });   // 펼침 상태도 새로고침 때 유지
  });
  alarmTrigger.addEventListener('click', () => {
    const alarm = selected?.alarm;
    if (alarm) toggleMarker(alarmTrigger, alarmMarkerButtons, alarm.firedAt, alarm.title, alarm);
  });
  Object.keys(horizonLabels).forEach(horizon => {
    byId(`evidence-trigger-${horizon}`).addEventListener('click', event => openEvidence(horizon, event.currentTarget));
  });
  byId('evidence-close').addEventListener('click', () => evidenceDrawer.close());
  evidenceDrawer.addEventListener('close', () => {
    unlockPageScroll();
    evidenceOpener?.focus({ preventScroll: true });
  });
  chartExpand.addEventListener('click', () => {
    if (canvas.hidden || chartDialog.open) return;
    lockPageScroll();
    chartSlot.style.minHeight = `${chartSlot.getBoundingClientRect().height}px`;
    byId('chart-dialog-title').textContent = `${selected.id} · 최근 ${CHART_HOURS}시간 위험 추이`;
    chartDialog.insertBefore(chartFigure, chartHistory);
    chartDialog.showModal();
    drawChart();
  });
  byId('chart-close').addEventListener('click', () => chartDialog.close());
  chartDialog.addEventListener('close', () => {
    chartSlot.append(chartFigure);
    chartSlot.style.removeProperty('min-height');
    unlockPageScroll();
    chartExpand.focus({ preventScroll: true });
    drawChart();
  });
  canvas.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !marker || chartDialog.open) return;
    const { button, buttons } = marker;
    clearMarker();
    (chartDialog.contains(button) ? buttons[0] : button).focus();
  });
  new ResizeObserver(drawChart).observe(canvas);
  window.addEventListener('wafers:themechange', () => drawChart());   // 테마를 바꾸면 차트 색(CSS 변수)을 다시 읽어 그린다

  byId('account-role').textContent = roleNames[session.role] ?? '운영팀';
  // 조치 기록·경보 확인의 작성자 이름(actorName)과 같은 이름을 헤더에 쓴다 (용어 정리 28 · 2026-12-11)
  byId('account-id').textContent = actorName();
  byId('logout-button').addEventListener('click', () => {
    // 로그인 상태(이 탭의 세션)만 지운다. 경보 확인·조치 기록은 DB 대신 쓰는 예시 기록이라 남겨 둔다
    try {
      sessionStorage.removeItem(WAFERS_SESSION_KEY);
      sessionStorage.removeItem(FILTER_VIEW_KEY);   // 다음 로그인은 다시 전체·펼침으로 시작
      if (window.wafersApi) sessionStorage.removeItem(window.wafersApi.REPLAY_KEY);   // 재생 위치·속도도 지움 (다음 로그인은 처음 시점부터)
    } catch { /* 저장소를 못 쓰면 이동만 한다 */ }
    location.replace(window.wafersLoginUrl('logout=1'));   // 방문 기록에서 대시보드를 지워 뒤로 가기로 못 돌아오게
  });
}

// 서버 조회 연결 층이 있으면 demo·demoFactors 를 서버 값으로 바꾼다. 파일이 없거나 ?api=off 면 예시 데이터 그대로.
(async () => {
  await window.wafersApi?.load({ demo, demoFactors });
  init();
})();
