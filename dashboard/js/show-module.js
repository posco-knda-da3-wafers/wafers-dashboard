// 모듈 하나를 골랐을 때 오른쪽 영역 전체를 맞춰 그린다 (각 카드 그리기 함수를 차례로 부름).
// 일반 script(전역 범위 공유): 최상위 이름이 다른 파일과 겹치면 안 된다. 로드 순서는 index.html 참고.
'use strict';

function showModule(module, announce = true) {
  const moduleChanged = selected?.id !== module?.id;
  clearMarker(false);
  selected = module;
  window.wafersApi?.onSelect?.(module);   // 서버 연결 층: 이 모듈의 현재 시점 추이가 없으면 받아 온다 (없으면 무시)
  if (moduleChanged) {
    setHistoryFormOpen(false);
    historyFilter = 'all';
  }
  historyAdd.disabled = !selected;
  moduleButtons.forEach((button, id) => button.setAttribute('aria-pressed', String(id === module?.id)));
  const heading = byId('trend-module');
  heading.replaceChildren();
  if (module) {
    heading.append(element('span', 'module-id mono', module.id), element('span', `status-tag status-${module.status}`, statusLabels[module.status]));
    // 원인 부위·조치 문구는 경보 상세(권장 조치 카드)가 있으면 거기서만 보여 준다 (같은 문장 반복 줄이기 · 2026-12-10)
    const adviceShown = Boolean(module.alarm) && Array.isArray(module.alarmAdvice) && module.alarmAdvice.length > 0;
    if (module.action && !adviceShown) heading.append(element('span', 'trend-context', module.action));
    // 대기 = 서버 hold: 30분 넘게 기록이 없어 위험도를 계산하지 않는 상태 (용어 정리 10: 비가동·판단 보류 → 대기)
    else if (module.status === 'idle') heading.append(element('span', 'trend-context', isServerMode() ? '대기 · 30분 넘게 기록 없음' : '대기 · 위험도 계산 안 함'));
  }

  const alarm = module?.alarm;
  const alarmTime = byId('trend-alarm-time');
  alarmTime.dateTime = alarm?.firedAt ?? '';
  alarmTime.textContent = alarm ? clockText(alarm.firedAt) : '';   // 발령 시각이 비었거나 날짜가 아니면 빈칸 (멈추지 않게)
  // 고압 규칙 경보(R2·R4)는 '고압 규칙 경보 R2 발령' 만 적고 '당시 n시간 %' 부분은 숨긴다
  const ruleAlarm = isRuleAlarm(alarm);
  byId('trend-alarm-kind').textContent = ruleAlarm ? `고압 규칙 경보${alarm.rule ? ` ${alarm.rule}` : ''} 발령` : '경보 발령';
  byId('trend-alarm-issued').hidden = ruleAlarm;
  byId('trend-alarm-horizon').textContent = alarmHorizonText(alarm);   // P2(12시간) 경보면 '12시간'
  byId('trend-alarm-risk').textContent = alarm && !ruleAlarm ? riskText(alarm.six) : '';
  byId('trend-alarm').hidden = !alarm;
  renderAlarmAck(alarm);

  const hasSix = updateReading('six', module?.six);
  const hasDay = updateReading('day', module?.day);
  const chartTrends = module ? getChartTrends(module) : [];
  const hasRisk = hasSix || hasDay || chartTrends.length > 0;   // 현재값이 없어도 추이가 있으면 차트를 그림
  renderAlarmState(module);
  trendTitleTools.hidden = !hasRisk;
  // 추이 API 만 실패했고 그릴 추이 선이 없으면 차트 안내·화면 읽기 요약에 그 사실을 적는다 (N-01)
  const trendFailed = Boolean(module?.trendFailed) && !chartTrends.some(trend => trend.values.length);
  const emptyMessage = !module ? '표시할 모듈이 없습니다.' : trendFailed ? '추이 데이터를 불러오지 못했습니다' : '예측 데이터 없음';
  const summary = hasRisk ? [
    `${module.id} 최근 ${CHART_HOURS}시간 냉각 고장 위험 추이.`,
    trendFailed ? '추이 데이터를 불러오지 못해 현재값만 표시합니다.' : '',
    `${horizonLabels.six} 위험도 ${hasSix ? riskText(module.six) : '데이터 없음'}, ${horizonLabels.day} 위험도 ${hasDay ? riskText(module.day) : '데이터 없음'}.`,
    hasSix ? `${HORIZON_HOURS.six}시간 기준 ${riskText(demo.limits.six)}.` : '',
    hasDay ? `${HORIZON_HOURS.day}시간 기준 ${riskText(demo.limits.day)}.` : ''
  ].filter(Boolean).join(' ') : module ? `${module.id} ${emptyMessage}` : emptyMessage;
  canvas.hidden = !hasRisk;
  alarmTrigger.disabled = !canMarkTime(alarm?.firedAt);
  canvas.setAttribute('aria-label', summary);
  byId('chart-empty').hidden = hasRisk;
  byId('chart-empty').textContent = emptyMessage;
  byId('chart-caption').hidden = !hasRisk;
  byId('limit-six').hidden = !chartTrends.some(trend => trend.horizon === 'six');
  byId('limit-day').hidden = !chartTrends.some(trend => trend.horizon === 'day');
  renderRiskBrief(module);
  renderHistory();
  drawChart();
  if (announce) byId('announcement').textContent = summary;
}
