// 위험 수치(3시간·12시간), 판정 진행 상태, 위험도 요약·권장 조치 카드.
// 일반 script(전역 범위 공유): 최상위 이름이 다른 파일과 겹치면 안 된다. 로드 순서는 index.html 참고.
'use strict';

function setReading(id, value) {
  const reading = byId(id);
  const available = Number.isFinite(value);
  reading.textContent = available ? value.toFixed(1) : '—';
  if (available) reading.append(element('span', 'risk-unit', '%'));
}

// 판정 상태 줄의 내용만 바꾼다. 줄 안의 ⓘ 단추(help-tips.js 가 붙임)는 지우지 않고 맨 끝에 둔다
// → 재생 틱마다 다시 그려도 열어 둔 설명 말풍선이 닫히거나 키보드 초점이 빠지지 않는다
function setStateLine(line, ...parts) {
  const icon = line.querySelector(':scope > .help-i');
  [...line.childNodes].forEach(node => { if (node !== icon) node.remove(); });
  parts.forEach(part => line.insertBefore(typeof part === 'string' ? document.createTextNode(part) : part, icon));
}

// ===== 판정 진행 상태 (alarm_states) =====
// 각 예측 구간: 경보 유지 중 → 유지 종료 시각 / 연속 초과 중 → n/기준회 / 그 외 → 기준 미만
function renderReadingState(horizon, module) {
  const line = byId(`state-${horizon}`);
  const value = module?.[horizon];
  line.hidden = !Number.isFinite(value);
  if (line.hidden) return;
  const state = module.alarmState ?? {};
  const steps = demo.model.debounceSteps;
  const until = horizon === 'six' ? state.p1ActiveUntil : state.p2ActiveUntil;
  const consec = (horizon === 'six' ? state.p1Consec : state.p2Consec) ?? 0;
  line.className = 'reading-state';
  if (until) {
    // 경보가 유지 중이면 종료 시각을 먼저 보여준다.
    line.classList.add('is-active', module.status === 'priority' ? 'status-priority' : 'status-watch');
    const untilText = clockText(until);   // 종료 시각이 날짜가 아니면 시각 없이 '중복 경보 방지 중'
    // 용어 정리 24 (2026-12-11): '경보 유지 · 03:40까지' → '03:40까지 · 중복 경보 방지'
    setStateLine(line, untilText ? `${untilText}까지 · 중복 경보 방지` : '중복 경보 방지 중');
    line.title = '이 시각까지 같은 경보를 다시 울리지 않습니다.';   // 유지 시간은 서버 경보 값(active_until)을 그대로 쓴다
  } else if (!Number.isFinite(demo.limits?.[horizon])) {
    // 서버가 경보 기준값을 주지 않았다 → 초과 여부를 판단할 수 없다 (예시 기준값으로 판정하지 않음)
    setStateLine(line, '기준값 없음');
    line.title = '서버에서 경보 기준값을 받지 못했습니다.';
  } else if (consec > 0) {
    // 기준을 넘은 횟수를 점으로 보여주고, 발령까지 남은 횟수를 적는다.
    line.classList.add('is-counting');
    const dots = element('span', 'consec-dots');
    dots.setAttribute('aria-hidden', 'true');
    for (let step = 0; step < steps; step += 1) dots.append(element('i', step < consec ? 'on' : ''));
    const left = steps - consec;
    // 쉬운 말로 (2026-12-10): '기준 넘음 · 1번 더 넘으면 경보' / 조건을 채웠는데 3시간 경보가 이미 유지 중이면 '3시간 경보에 포함'
    // 용어 정리 25 (2026-12-11): '기준 초과 2회 연속 · 3시간 경보에 포함됨'. 같은 줄의 '기준 넘음'도 '기준 초과'로 맞춤
    const note = left > 0 ? ` · ${left}번 더 넘으면 경보` : state.p1ActiveUntil ? ` · ${HORIZON_HOURS.six}시간 경보에 포함됨` : '';
    setStateLine(line, dots, `기준 초과${left > 0 ? '' : ` ${steps}회 연속`}${note}`);
    line.title = `${steps}회 연속으로 기준을 넘으면 경보가 발령됩니다.`;
  } else {
    setStateLine(line, '기준 미만');
    line.title = '';
  }
}

function renderAlarmState(module) {
  renderReadingState('six', module);
  renderReadingState('day', module);
  // 고압 재가동 규칙(R2·R4)이 유지 중이면 경보와 별도로 한 줄 표시
  const state = module?.alarmState ?? {};
  const rules = [['R2', state.r2ActiveUntil], ['R4', state.r4ActiveUntil]].filter(([, until]) => until);
  const ruleLine = byId('rule-state');
  ruleLine.hidden = rules.length === 0;
  ruleLine.textContent = rules.map(([name, until]) => (clockText(until) ? `고압 재가동 규칙 ${name} 관찰 · ${clockText(until)}까지` : `고압 재가동 규칙 ${name} 관찰 중`)).join(' / ');
}

// 이 모듈·예측 구간의 기여 요인 (모듈 자체 요인 → 상태 공통 예시 순)
function factorsFor(module, horizon) {
  const own = demoFactors[module?.id]?.[horizon];
  return { own, factors: own ?? demoFactors[module?.status]?.[horizon] ?? [] };
}
function updateReading(horizon, value) {
  setReading(`risk-${horizon}`, value);
  const trigger = byId(`evidence-trigger-${horizon}`);
  const available = Number.isFinite(value);
  trigger.querySelector('.risk-hint').textContent = '근거 보기';   // '· 요인 없음' 꼬리말은 뺐다 (요인이 없으면 근거 창 안에서 한 줄로 안내 · 2026-12-10)
  trigger.disabled = !available;
  if (available) trigger.setAttribute('aria-describedby', 'trend-prediction');
  else trigger.removeAttribute('aria-describedby');
  trigger.setAttribute('aria-label', available
    ? `${horizonLabels[horizon]} 위험도 ${riskText(value)} 예측 근거 보기`
    : `${horizonLabels[horizon]} 위험도 데이터 없음`);
  return available;
}

// ===== 위험도 요약 · 권장 조치 카드 (예전 다음 조치 카드 자리) =====
// 읽기 데이터만 쓴다: 3시간 위험도 시계열(hourlySix, 1시간 고정 칸 · 마지막 칸 = 화면 기준 시각 · 빈 칸 null), 활성 경보, 경보 상세 권장 조치.
// 재생 막대로 시점을 바꾸면 refreshBoard → showModule 로 다시 불려 그 시점 기준으로 계산된다.
const RISK_DELTA_HOURS = 3;   // 증감 비교 기준: 몇 시간 전과 비교할지 (1~11: 서버 1시간 칸이 12개라 12시간 전 칸은 없음. 단기 예측 구간 3시간에 맞춤). 바꾸면 문구도 함께 바뀐다
const RISK_FLAT = 0.05;       // 이보다 작은 변화(%p)는 '변화 없음'

// 순수 계산: { now, base, delta } (없는 값은 null)
function riskChange(module, hours = RISK_DELTA_HOURS) {
  const values = Array.isArray(module?.hourlySix) ? module.hourlySix : [];
  const last = values.length ? values[values.length - 1] : null;
  const now = Number.isFinite(module?.six) ? module.six : Number.isFinite(last) ? last : null;
  // 고정 시간 칸이므로 뒤에서 hours 번째 칸 = 정확히 기준 시각 - hours시간. 그 칸이 비어 있으면(null) 비교하지 않는다
  const baseValue = values.length > hours ? values[values.length - 1 - hours] : null;
  const base = Number.isFinite(baseValue) ? baseValue : null;
  return { now, base, delta: now != null && base != null ? now - base : null };
}

// 경과 시간 문구: 45분 / 3시간 20분 / 2일 5시간
function elapsedText(ms) {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  if (minutes < 60) return `${minutes}분`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간${minutes % 60 ? ` ${minutes % 60}분` : ''}`;
  return `${Math.floor(hours / 24)}일${hours % 24 ? ` ${hours % 24}시간` : ''}`;
}

function renderRiskBrief(module) {
  const serverMode = isServerMode();
  byId('risk-brief-module').textContent = module?.id ?? '';
  byId('risk-brief-delta-label').textContent = `${RISK_DELTA_HOURS}시간 전 대비`;
  byId('risk-brief-summary').hidden = !module;

  // 위: 현재값 · 증감 · 경보 경과
  const { now, base, delta } = riskChange(module);
  byId('risk-brief-now').textContent = now != null ? riskText(now) : module?.status === 'idle' ? '대기' : '—';
  const change = byId('risk-brief-change');
  change.replaceChildren();
  change.className = 'risk-brief-change';
  if (delta == null) {
    change.textContent = now == null ? '비교 불가' : `${RISK_DELTA_HOURS}시간 전 값 없음`;
  } else if (Math.abs(delta) < RISK_FLAT) {
    change.textContent = '변화 없음';
  } else {
    const up = delta > 0;
    change.classList.add(up ? 'is-up' : 'is-down');
    const arrow = element('span', 'effect-arrow', up ? '▲' : '▼');
    arrow.setAttribute('aria-hidden', 'true');
    change.append(arrow, `${Math.abs(delta).toFixed(1)}%p ${up ? '증가' : '감소'}`);
  }
  const baseLine = byId('risk-brief-base');
  // 지금 값이 없으면(대기) 비교하지 않으므로 이전 값 줄도 숨긴다 ('비교 불가' 옆에 숫자만 남지 않게)
  const showBase = base != null && now != null;
  baseLine.textContent = showBase ? `${kstTime.format(snapshotAt - RISK_DELTA_HOURS * hourMs)} 기준 ${riskText(base)}` : '';
  baseLine.hidden = !showBase;

  const alarm = module?.alarm;
  const alarmText = byId('risk-brief-alarm');
  alarmText.replaceChildren();
  const firedAt = Date.parse(alarm?.firedAt ?? '');
  // 경보 줄은 '얼마나 지났나'와 경보 번호만 (날짜·당시 위험도는 추이 머리줄·조치 기록에 있으므로 반복하지 않는다 · 2026-12-10)
  const ruleName = isRuleAlarm(alarm) ? ` · 고압 재가동 규칙${alarm.rule ? ` ${alarm.rule}` : ''}` : '';   // 고압 규칙 경보: 규칙 이름만
  if (alarm && Number.isFinite(firedAt)) {
    alarmText.append(element('strong', null, `발령 후 ${elapsedText(snapshotAt - firedAt)} 경과`),
      element('div', 'muted', `${alarm.id != null ? `경보 #${alarm.id} · ` : ''}${clockText(alarm.firedAt) ?? ''} 발령${ruleName}`));
  } else if (alarm) {
    // 발령 시각이 비었거나 날짜가 아니어도 경보는 있다 → 추이 쪽 '경보 발령'과 같게 '경보 발령 중'으로 (예전: '활성 경보 없음')
    alarmText.append(element('strong', null, '경보 발령 중'),
      element('div', 'muted', `${alarm.id != null ? `경보 #${alarm.id}` : '발령 시각 미상'}${ruleName}`));
  } else if (module?.status === 'idle') {
    alarmText.append(element('span', 'muted', serverMode ? '대기 · 30분 넘게 기록 없음' : '대기 · 경보 계산 안 함'));
  } else {
    alarmText.append(element('span', 'muted', module ? '활성 경보 없음' : ''));
  }

  // 아래: 권장 조치 (경보 상세 상위 원인 부위 3곳)
  const advice = alarm ? module.alarmAdvice : null;
  const items = Array.isArray(advice) ? advice.slice(0, 3) : [];
  byId('risk-brief-list').replaceChildren(...items.map(item => {
    const li = element('li');
    li.append(element('strong', null, item.subsystem), element('span', 'share', `위험 비중 ${item.share}`),
      element('p', null, item.action || '권장 조치 정보 없음 · 부위 점검'));
    return li;
  }));
  byId('risk-brief-list').hidden = !items.length;
  byId('risk-brief-advice-note').textContent = items.length ? (serverMode ? '위험 비중이 큰 순서' : '예시 · 위험 비중이 큰 순서') : '';
  const empty = byId('risk-brief-empty');
  empty.hidden = items.length > 0;
  empty.textContent = !module ? '선택할 수 있는 모듈이 없습니다.'
    : module.status === 'idle' && !alarm ? '대기 중인 모듈이라 위험도를 계산하지 않습니다. 권장 조치가 없습니다.'
    : !alarm ? '활성 경보가 없어 권장 조치가 없습니다. 경보가 발령되면 경보 상세의 원인 부위와 권장 조치를 보여 줍니다.'
    : isRuleAlarm(alarm) && !items.length ? '고압 재가동 규칙 경보는 위험도(%) 예측 경보가 아니어서 원인 부위별 권장 조치가 없습니다.'
    : !Array.isArray(advice) ? '경보 상세를 아직 받지 못해 권장 조치를 표시할 수 없습니다.'
    : '경보 상세에 위험을 올린 원인 부위(요인)가 없어 권장 조치를 정할 수 없습니다.';
}
