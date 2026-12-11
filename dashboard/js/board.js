// 모듈별 현황·상태 필터·좁은 화면 배치·기준 시각 표시, 재생 막대가 부르는 다시 그리기(refreshBoard).
// 일반 script(전역 범위 공유): 최상위 이름이 다른 파일과 겹치면 안 된다. 로드 순서는 index.html 참고.
'use strict';

function matchesFilter(module, status) {
  if (status === 'attention') return module.status === 'watch' || module.status === 'priority';
  if (status === 'work') {
    const workStatus = module.workOrder?.status;
    return Boolean(workStatus && workStatus !== 'returned');
  }
  return status === 'total' || module.status === status;
}

function arrangeDashboard() {
  const compact = compactDashboard.matches;
  const focused = document.activeElement;
  const equipmentStack = byId('equipment-stack');
  const trend = byId('trend');
  const trendTop = byId('trend-top');

  const riskBrief = byId('risk-brief');
  if (compact) {
    byId('history').before(riskBrief);
    byId('detail-stack').prepend(trendTop);
    modulePicker.append(equipment);
    if (equipment.contains(focused)) modulePicker.open = true;
  } else {
    equipmentStack.append(equipment, riskBrief);
    trend.prepend(trendTop);
  }

  equipmentStack.hidden = compact;
  modulePicker.hidden = !compact;
  trendTop.classList.toggle('trend', compact);
  byId('trend-title').textContent = compact ? '냉각 고장 위험도' : '냉각 고장 위험 추이';
  byId('trend-chart-title').hidden = !compact;
  trend.setAttribute('aria-labelledby', compact ? 'trend-chart-title' : 'trend-title');

  if (focused === modulePickerButton && !compact) {
    (moduleButtons.get(selected?.id) ?? filterToggle).focus({ preventScroll: true });
  } else if (document.activeElement !== focused) {
    focused?.focus({ preventScroll: true });
  }
}

function renderBoard() {
  // 서버 데이터에는 작업지시 정보가 없어 '미완료 작업'이 늘 0건이 된다 → 서버 모드에서는 칸을 숨긴다 (예시 모드만 표시 · 2026-12-10)
  const withWork = !isServerMode();
  byId('summary').classList.toggle('is-five', !withWork);
  ['attention', 'work', 'total', 'normal', 'watch', 'priority'].filter(status => withWork || status !== 'work').forEach(status => {
    const label = statusLabels[status];
    const count = demo.modules.filter(module => matchesFilter(module, status)).length;
    if (status === 'priority') byId('priority-count').textContent = count;
    const isWork = status === 'work';
    const item = element('li');
    const button = element('button', `status-${status}`);
    button.type = 'button';
    button.setAttribute('aria-controls', 'module-grid');
    button.setAttribute('aria-label', isWork ? `${label} ${count}건 보기` : `${label} 모듈 ${count}개 보기`);
    const value = element('strong', 'stat-value mono', isWork ? String(count) : String(count).padStart(2, '0'));
    if (isWork) value.append(element('span', 'stat-unit', '건'));
    button.append(element('span', 'stat-title', label), value);
    button.addEventListener('click', () => setFilter(status));
    filterButtons.set(status, button);
    item.append(button);
    byId('summary').append(item);
  });

  demo.modules.forEach(module => {
    const name = module.id.slice(0, 2);
    if (!equipmentGroups.has(name)) {
      const column = element('li', 'equipment-column');
      const heading = element('p', 'equipment-name');
      heading.append(element('b', 'mono', name), '호기');
      column.append(heading);
      equipmentGroups.set(name, column);
      byId('module-grid').append(column);
    }

    const button = element('button', `module status-${module.status}`);
    button.type = 'button';
    button.setAttribute('aria-label', `${module.id} ${statusLabels[module.status]}${module.status === 'idle' ? ' · 30분 넘게 기록이 없어 위험도를 계산하지 않음' : ''}`);
    if (module.status === 'idle') button.title = '대기: 30분 넘게 기록이 없어 위험도를 계산하지 않는 상태';   // 마우스를 올리면 뜻 표시
    button.setAttribute('aria-controls', 'trend-top risk-brief trend history');
    button.append(element('b', 'mono', module.id.slice(2)), element('span', null, statusLabels[module.status]));
    button.addEventListener('click', () => {
      showModule(module);
      if (compactDashboard.matches && modulePicker.open) {
        modulePicker.open = false;
        modulePickerButton.focus();
      }
    });
    moduleButtons.set(module.id, button);
    equipmentGroups.get(name).append(button);
  });
}

// keepId: 필터에 안 맞아도 계속 보여 줄 모듈 (재생 중 다시 그릴 때 보던 모듈)
function setFilter(status, announce = true, keepId = null) {
  const label = statusLabels[status];
  byId('equipment-layout').classList.toggle('is-filtered', status !== 'total');
  byId('filter-label').textContent = status === 'total' ? '상태 필터' : `상태 필터 · ${label}`;
  filterButtons.forEach((button, key) => button.setAttribute('aria-pressed', String(key === status)));
  saveFilterView({ status });   // 새로고침해도 같은 필터로 열리게 저장

  const kept = demo.modules.find(module => module.id === keepId && !matchesFilter(module, status));   // 필터 밖이지만 유지할 모듈
  const matches = demo.modules.filter(module => matchesFilter(module, status) || module === kept);
  const matchingIds = new Set(matches.map(module => module.id));
  const matchingGroups = new Set(matches.map(module => module.id.slice(0, 2)));
  moduleButtons.forEach((button, id) => { button.hidden = !matchingIds.has(id); });
  equipmentGroups.forEach((column, name) => { column.hidden = !matchingGroups.has(name); });

  const hasMatches = matches.length > 0;
  const overview = `${label} · ${matchingGroups.size}호기, 모듈 ${matches.length - (kept ? 1 : 0)}개${kept ? ` · ${kept.id}는 보던 모듈이라 유지` : ''}`;
  const emptyMessage = status === 'attention' ? '현재 점검 대상(관찰·우선 점검) 없음'
    : status === 'work' ? '현재 미완료 작업 없음'
    : '해당 상태의 모듈이 없습니다.';
  byId('equipment-note').textContent = overview;
  byId('equipment-note').hidden = !hasMatches;
  byId('module-grid').hidden = !hasMatches;
  byId('equipment-empty').textContent = emptyMessage;
  byId('equipment-empty').hidden = hasMatches;

  if (!matchingIds.has(selected?.id)) {
    showModule(matches.find(module => module.id === demo.defaultModule) ?? matches[0], false);
  }
  if (announce) {
    byId('announcement').textContent = selected ? `${overview}. ${selected.id}의 위험도를 표시합니다.` : emptyMessage;
  }
}

// 기준 시각 표시 (헤더 · 추이 제목 · 기준일 · 차트 기간). 재생 시점이 바뀌면 다시 부른다.
function renderSnapshot() {
  snapshotAt = Date.parse(demo.snapshot);
  from = snapshotAt - CHART_HOURS * hourMs;
  const snapshotTime = kstTime.format(snapshotAt);
  const headerSnapshotTime = byId('header-snapshot-time');
  headerSnapshotTime.dateTime = demo.snapshot;
  // 헤더 하나에 날짜와 시각을 함께 적고, 제목줄의 '데이터 기준일'은 숨긴다 (기준 시각 반복 줄이기 · 2026-12-10)
  // 연도까지 적어 조치 기록(YYYY.MM.DD)과 표기를 맞춘다 (용어 정리 27 · 2026-12-11)
  headerSnapshotTime.textContent = `${kstDate.format(snapshotAt).replaceAll('-', '.')} ${snapshotTime}`;
  const trendPredictionTime = byId('trend-prediction-time');
  trendPredictionTime.dateTime = demo.snapshot;
  trendPredictionTime.textContent = snapshotTime;
  const snapshot = byId('snapshot');
  snapshot.dateTime = kstDate.format(snapshotAt);
  snapshot.textContent = snapshot.dateTime.replaceAll('-', '.');
  byId('limit-six').textContent = `${HORIZON_HOURS.six}시간 기준 ${riskText(demo.limits.six)}`;
  byId('limit-day').textContent = `${HORIZON_HOURS.day}시간 기준 ${riskText(demo.limits.day)}`;
  // 그래프 구간 글자는 CHART_HOURS 한 곳을 따른다 (index.html 의 '12시간'은 처음 그리기 전 자리 글자)
  byId('trend-chart-title').textContent = `최근 ${CHART_HOURS}시간 위험 추이`;
  byId('chart-history-empty').textContent = `최근 ${CHART_HOURS}시간에 표시할 조치 기록이 없습니다.`;
  if (!chartDialog.open) byId('chart-dialog-title').textContent = `최근 ${CHART_HOURS}시간 위험 추이`;
  byId('chart-period').textContent = `최근 ${CHART_HOURS}시간 · ${kstDay.format(from)} ${kstTime.format(from)} – ${kstDay.format(snapshotAt)} ${kstTime.format(snapshotAt)} KST`;
}
// ===== 다시 그리기 입구: 재생 막대가 시점을 바꾸면 서버 연결 층이 부른다 (예시 모드에서는 쓰이지 않음) =====
function refreshBoard() {
  const focusedId = [...moduleButtons].find(([, button]) => button === document.activeElement)?.[0];
  const filter = [...filterButtons].find(([, button]) => button.getAttribute('aria-pressed') === 'true')?.[0] ?? 'attention';
  const keepId = selected?.id;
  renderSnapshot();
  renderModelInfo();   // 뒤늦게 받은 서버 기준값(thr_p1·thr_p2)이 모델 정보 창의 경보 기준 문장에도 반영되게
  // 모듈별 현황을 새 상태로 다시 만든다
  byId('summary').replaceChildren();
  byId('module-grid').replaceChildren();
  filterButtons.clear();
  equipmentGroups.clear();
  moduleButtons.clear();
  renderBoard();
  setFilter(filter, false, keepId);   // 보던 모듈은 필터에서 빠져도 유지 (재생 중 다른 모듈로 넘어가지 않게)
  // 보고 있던 모듈은 새 값으로 다시 표시
  const next = demo.modules.find(module => module.id === keepId);
  if (next && !moduleButtons.get(next.id)?.hidden) showModule(next, false);
  moduleButtons.get(focusedId)?.focus({ preventScroll: true });
}
