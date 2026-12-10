// 모델 정보 창 (간소화판): 지금 쓰는 모델 · 경보 기준 · 성능 4개, 나머지는 접힌 '상세 보기'.
// 일반 script(전역 범위 공유): 최상위 이름이 다른 파일과 겹치면 안 된다. 로드 순서는 index.html 참고.
// 값 출처: 버전·기준값 = 서버(DB models → /api/tools), 성능·구성 = model-catalog.js(버전별 고정값),
//          레지스트리 버전 표 = mlops-panel.js(/api/v1/models, 상세 보기 안 #model-registry-slot 에 들어감)
'use strict';

function fillFacts(list, rows) {
  // [이름, 값] 목록을 dt/dd로 채운다. 값이 노드면 그대로 붙인다.
  list.replaceChildren(...rows.flatMap(([name, value]) => {
    const dd = document.createElement('dd');
    dd.append(value);
    return [element('dt', '', name), dd];
  }));
}

// ===== 서버(DB) 모델 정보 =====
// api-adapter.js 의 loadModel(): /api/models/active + /api/models/{버전}/metrics. 경로가 없는 서버면 null 로 남고 고정값을 쓴다.
let modelServer = null;
let modelServerAsked = false;

function requestServerModel() {
  // 처음 그릴 때 한 번만 묻는다. 받으면 판정 설정을 DB 값으로 바꾸고 다시 그린다.
  if (modelServerAsked || !window.wafersApi?.loadModel) return;
  modelServerAsked = true;
  window.wafersApi.loadModel().then(result => {
    if (!result?.active) return;
    modelServer = result;
    const active = result.active;
    if (Number.isFinite(active.debounce_steps)) demo.model.debounceSteps = active.debounce_steps;
    if (Number.isFinite(active.cooldown_hours)) demo.model.cooldownHours = active.cooldown_hours;
    if (typeof active.is_active === 'boolean') demo.model.isActive = active.is_active;
    renderModelInfo();
    renderModelPerf();
  });
}

// DB 성능 지표 행 → 카드 값. 카드 4개 + F2 가 모두 있어야 쓴다 (일부만 있으면 고정값과 섞지 않음)
function serverMetrics() {
  const rows = modelServer?.metrics ?? [];
  if (!rows.length) return null;
  const pick = name => rows.find(row => row.metric_name === name)?.metric_value;
  const values = { recall: pick('recall_observed'), precision: pick('precision'), faPerWeek: pick('fa_per_week'),
    leadHours: pick('lead_median_hours'), f2: pick('f2_observed') };
  if (Object.values(values).some(value => !Number.isFinite(value))) return null;
  const target = Number(/FA_([\d.]+)/.exec(rows[0].operating_point ?? '')?.[1]);   // 운영점 이름 FA_1.5 → 목표 1.5회/주
  return { ...values, faTarget: Number.isFinite(target) ? target : null };
}

// 서버 목록 한 줄 → 카드 값. metrics['20_tools'](판정 평가 구간, 20대) 우선, 없으면 줄 맨 위 값(recall·f2·fa_per_tool_week)
// 하나도 없으면 null. 일부만 있으면 있는 것만 보이고 나머지 카드는 '—'
function registryMetrics(model) {
  if (!model) return null;
  const set = model.metrics?.['20_tools'] ?? {};
  const total = num(set.total_events), missed = num(set.missed);
  const dispatches = num(set.total_dispatches), hits = num(set.covering_unique_dispatches);
  const values = {
    recall: num(set.event_coverage_rate) ?? num(model.recall),
    precision: num(set.dispatch_hit_rate),
    faPerWeek: num(set.fa_per_tool_week) ?? num(model.fa_per_tool_week),
    leadHours: num(set.median_lead_hours),
    f2: num(set.f2) ?? num(model.f2)
  };
  if (Object.values(values).every(value => value === null)) return null;
  return { ...values, source: 'registry',
    recallCounts: total !== null && missed !== null ? [total - missed, total] : null,
    precisionCounts: dispatches !== null && hits !== null ? [hits, dispatches] : null,
    faTarget: num(model.gate?.fa_cap) };
}

// 평가 구간 표시 (서버 eval_window 가 문자열·배열·객체 어느 모양이어도 한 줄로)
function evalWindowText(model) {
  const value = model?.eval_window;
  if (value == null || value === '') return null;
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.join(' ~ ');
  return Object.entries(value).map(([key, item]) => `${key} ${item}`).join(' · ');
}

// 카드에 쓸 성능: DB 값 우선, 없으면 버전별 고정값. 건수는 DB 비율이 고정값과 같을 때만 붙인다 (DB 에 건수가 없음)
function modelMetrics() {
  // 서버 목록을 받았으면 그 값만 쓴다. 비어 있으면 고정값으로 메우지 않고 null('서버에 성능 정보 없음')
  if (modelRegistry) return registryMetrics(registryModel(resolveModel().version));
  const fixed = modelCatalogEntry()?.metrics ?? null;
  const server = serverMetrics();
  if (!server) return fixed ? { ...fixed, source: 'fixed' } : null;
  const same = (a, b) => Number.isFinite(b) && Math.abs(a - b) < 0.0005;
  return { ...server, source: 'db',
    recallCounts: same(server.recall, fixed?.recall) ? fixed.recallCounts : null,
    precisionCounts: same(server.precision, fixed?.precision) ? fixed.precisionCounts : null,
    faTarget: server.faTarget ?? fixed?.faTarget ?? null };
}

// 예시 버전은 처음 값을 따로 둔다 (renderModelInfo 가 demo.model.version 을 화면 표시값으로 덮어쓰므로)
const EXAMPLE_MODEL_VERSION = demo.model.version;

// ===== 서버 모델 목록 (/api/v1/models, mlops-panel.js 가 받아 나눠 줌) =====
// 받으면 창의 이름·예측 구간·기준값·성능·판정을 이 값으로 채운다. 못 받으면(null) model-catalog.js 고정값을 예비로 쓴다.
let modelRegistry = Array.isArray(window.wafersModelRegistry?.models) ? window.wafersModelRegistry : null;
document.addEventListener('wafers-models:ready', event => {
  modelRegistry = Array.isArray(event.detail?.models) ? event.detail : null;
  renderModelInfo();
  renderModelPerf();
});

// 서버 목록에서 버전 한 줄 찾기 (없으면 null)
function registryModel(version) {
  return version ? modelRegistry?.models?.find(model => model.version === version) ?? null : null;
}

// 숫자만 통과 (서버가 null·문자열을 주면 null)
function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// 예측 구간 [짧은, 긴] 을 서버 값에서 읽는다: display_name '(6h·24h)' → 버전 이름 '3h12h' 순. 못 읽으면 null
function registryHorizons(model) {
  if (!model) return null;
  const fromName = /\((\d+)\s*h\s*[·,/]\s*(\d+)\s*h\)/i.exec(model.display_name ?? '');
  const fromVersion = /(\d+)h_?(\d+)h/i.exec(model.version ?? '');
  const hit = fromName ?? fromVersion;
  return hit ? [Number(hit[1]), Number(hit[2])] : null;
}

// ===== 지금 쓰는 모델 판별 =====
// 다음 순서로 정한다.
//  0) 서버 모델 목록(/api/v1/models)의 active_version — 운영 중 버전에 대한 서버의 공식 답
//  1) DB models (로컬 시험 API 의 /api/models/active)
//  2) 예측 응답(/api/tools/{id}/predictions)의 model_version — 서버가 버전 이름을 직접 준다
//  3) /api/tools 응답의 model_version — 예측 응답에 이름이 없을 때 쓰는 서버 버전 이름
//  4) 예측 응답의 기준값(thr_p1·thr_p2)과 같은 기준값을 가진 버전 (model-catalog.js, 버전 이름이 없는 옛 서버용)
//  5) 예시 모드면 board-data.js 의 예시 버전
// how: 'registry' | 'db' | 'api' | 'tools' | 'threshold' | 'example' | 'unknown'
function resolveModel() {
  const official = modelRegistry?.active_version;
  if (official) return { version: official, entry: MODEL_CATALOG[official] ?? null, how: 'registry' };
  const active = modelServer?.active;
  if (active?.model_version) return { version: active.model_version, entry: MODEL_CATALOG[active.model_version] ?? null, how: 'db' };
  // 예측 응답에 실린 버전 이름 (장비마다 다를 수 있어 가장 많은 버전을 고른다)
  const counts = new Map();
  demo.modules.forEach(module => { if (module.modelVersion) counts.set(module.modelVersion, (counts.get(module.modelVersion) ?? 0) + 1); });
  const named = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (named) return { version: named, entry: MODEL_CATALOG[named] ?? null, how: 'api' };
  // 예측 응답에 이름이 없으면 /api/tools 의 버전 이름을 쓴다 (기준값이 목록에 없어도 '확인 불가'로 떨어지지 않게)
  const toolsName = demo.model.toolsVersion;
  if (toolsName) return { version: toolsName, entry: MODEL_CATALOG[toolsName] ?? null, how: 'tools' };
  const raw = demo.modules.find(module => module.rawLimits)?.rawLimits;
  if (raw) {
    const near = (a, b) => Math.abs(Number(a) - b) < 5e-7;   // 소수 6자리 고정값과 원값 비교
    const hit = Object.entries(MODEL_CATALOG).find(([, item]) => near(item.thresholdExact.six, raw.six) && near(item.thresholdExact.day, raw.day));
    return hit ? { version: hit[0], entry: hit[1], how: 'threshold' } : { version: null, entry: null, how: 'unknown' };
  }
  return { version: EXAMPLE_MODEL_VERSION, entry: MODEL_CATALOG[EXAMPLE_MODEL_VERSION] ?? null, how: 'example' };
}

// 지금 모델의 고정 설명값 (목록에 없으면 null)
function modelCatalogEntry() {
  return resolveModel().entry;
}

// 예측 구간 [짧은, 긴]: 목록 값이 있으면 그 값, 없으면 화면 문구 기준
function modelHorizons() {
  // 서버 목록의 표시 이름·버전 이름 → 고정 목록 → 화면 문구 기준 순서
  const resolved = resolveModel();
  return registryHorizons(registryModel(resolved.version)) ?? resolved.entry?.horizons ?? SCREEN_HORIZONS;
}

// 정밀 기준값: DB models(thr_p1·thr_p2) → 예측 응답 원값 → 버전별 고정값 순서
function exactThresholds() {
  // 서버 목록의 thr_p1·thr_p2 가 있으면 그 값을 먼저 쓴다
  const listed = registryModel(resolveModel().version);
  if (num(listed?.thr_p1) !== null && num(listed?.thr_p2) !== null) return { six: listed.thr_p1.toFixed(6), day: listed.thr_p2.toFixed(6) };
  const active = modelServer?.active;
  if (Number.isFinite(active?.thr_p1) && Number.isFinite(active.thr_p2)) {
    return { six: active.thr_p1.toFixed(6), day: active.thr_p2.toFixed(6) };
  }
  const raw = demo.modules.find(module => module.rawLimits)?.rawLimits;
  if (raw) return { six: raw.six.toFixed(6), day: raw.day.toFixed(6) };
  return modelCatalogEntry()?.thresholdExact ?? demo.model.thresholdExact;
}

// 굵게 표시할 조각을 섞어 문장을 만든다: ['보통 글', ['굵게'], ...]
function richText(parts) {
  const span = element('span');
  span.append(...parts.map(part => Array.isArray(part) ? element('b', null, part[0]) : part));
  return span;
}

// ===== 성능 카드 4개 =====
function renderModelPerf() {
  const entry = modelCatalogEntry();
  const m = modelMetrics();
  const box = byId('model-kpis');
  const scope = byId('model-perf-scope');
  if (!m) {
    // 서버 목록에 값이 없거나 목록에 없는 버전: 다른 모델 숫자나 임의 값으로 채우지 않는다
    box.replaceChildren(element('p', 'model-empty', modelRegistry
      ? '서버에 이 버전의 성능 정보가 없습니다 (DB 평가 지표가 비어 있음).'
      : '이 버전의 성능 정보는 아직 화면에 등록되지 않았습니다.'));
    scope.textContent = '';
    // 창 맨 아래 출처 문구도 서버 목록 기준으로 맞춘다 (성능 칸이 비어도 예전 '고정 값' 문구가 남지 않게)
    const emptyFoot = document.querySelector('#model-dialog .model-footnote');
    if (emptyFoot && modelRegistry) emptyFoot.textContent = '버전·예측 구간·경보 기준값·판정은 서버(/api/v1/models) 값입니다. 서버에 성능 지표가 없어 성능은 비워 둡니다.';
    return;
  }
  // 서버 값이 일부 비어 있으면 그 카드만 '—'
  const pct = value => (Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : '—');
  const fix = (value, digits) => (Number.isFinite(value) ? value.toFixed(digits) : '—');
  // 단위를 붙이는 값: 값이 없으면 단위 없이 '—' 만 ('—시간'·'주 —회' 처럼 보이지 않게)
  const withUnit = (value, digits, before, after) => (Number.isFinite(value) ? `${before}${value.toFixed(digits)}${after}` : '—');
  // 고정값 중 출처를 아직 확인하지 못한 항목 (model-catalog.js 의 unverified). DB 값을 쓸 때는 표시하지 않는다
  const unverified = new Set(m.source === 'fixed' ? entry?.unverified ?? [] : []);
  // 비율로 계산한 건수 (model-catalog.js 의 estimatedCounts). DB 값이어도 건수는 고정값을 붙이므로 출처와 무관하게 표시한다
  const estimated = new Set(entry?.estimatedCounts ?? []);
  const about = key => (estimated.has(key) ? '약 ' : '');   // 계산값이면 '약 ' 을 붙여 확정 건수처럼 보이지 않게
  const cards = [
    ['recall', '고장 포착률', pct(m.recall), m.recallCounts ? `실제 고장 ${m.recallCounts[1]}건 중 ${about('recall')}${m.recallCounts[0]}건을 미리 경보${estimated.has('recall') ? ' (비율로 계산)' : ''}` : '실제 고장 중 미리 경보한 비율'],
    ['precision', '출동 적중률', pct(m.precision), m.precisionCounts ? `경보 ${m.precisionCounts[1]}건 중 ${about('precision')}${m.precisionCounts[0]}건이 실제 고장` : '경보 중 실제 고장으로 이어진 비율'],
    ['faPerWeek', '오경보', withUnit(m.faPerWeek, 2, '주 ', '회'), Number.isFinite(m.faTarget) ? `장비 1대 기준 · 목표 주 ${m.faTarget.toFixed(1)}회 이하` : '장비 1대 기준'],
    // 용어는 '중앙값'으로 통일 (DB 지표 이름 lead_median_hours). 출처 확인 전이면 같은 줄에 '출처 확인 중'을 함께 적는다
    ['leadHours', '미리 알린 시간', withUnit(m.leadHours, 1, '', '시간'), `경보부터 고장까지 중앙값${unverified.has('leadHours') ? ' · 출처 확인 중' : ''}`]
  ];
  box.replaceChildren(...cards.map(([key, name, value, note]) => {
    const card = element('div', 'model-kpi');
    const title = element('span', null, name);
    if (unverified.has(key)) {
      // 값은 그대로 두고 '확인 중' 표시만 붙인다 (값을 지어내지 않음)
      const badge = element('em', 'model-kpi-check', '확인 중');
      badge.title = '출처(wafers-core 평가 결과)를 확인하고 있는 값입니다';
      title.append(' ', badge);
    }
    card.append(title, element('strong', null, value), element('small', null, note));
    return card;
  }));
  // 출처: DB 성능 기록이면 그렇다고 적고, 고정값이면 평가 범위만 적는다
  const window_ = evalWindowText(registryModel(resolveModel().version));
  const basis = m.source === 'registry' ? `서버 판정 평가 구간${window_ ? `(${window_})` : ''} · 장비 20대` : m.source === 'db' ? 'DB 성능 기록(시험 구간 70~100% · 장비 20대)' : (entry?.evalScope.split(' · ').slice(0, 3).join(' · ') ?? '');
  const estimatedShown = [...estimated].some(key => m[`${key}Counts`]);   // '약 n건' 이 실제로 화면에 나왔는지
  scope.textContent = `${basis} 기준 · 고장을 놓치지 않는 쪽(포착률)을 우선해 기준을 정했습니다.${unverified.size ? ' ‘확인 중’ 표시 값은 출처를 확인하고 있습니다.' : ''}${estimatedShown ? ' ‘약’ 건수는 비율로 계산한 값입니다.' : ''}`;
  // 창 맨 아래 출처 문구: 성능을 DB 에서 받았는지 고정값인지에 맞춘다
  const footnote = document.querySelector('#model-dialog .model-footnote');
  if (footnote) footnote.textContent = m.source === 'registry' ? '버전·예측 구간·경보 기준값·성능·판정은 서버(/api/v1/models) 값, 구성은 버전별 고정 값입니다.' : m.source === 'db' ? '버전·경보 기준값과 성능은 서버(DB) 값, 구성은 버전별 고정 값입니다.' : '버전·경보 기준값은 서버(DB) 값, 성능·구성은 버전별 고정 값입니다.';
}

// ===== 지금 쓰는 모델 · 경보 기준 · 상세 =====
function renderModelInfo() {
  requestServerModel();
  const model = demo.model;
  const resolved = resolveModel();
  const entry = resolved.entry;
  model.version = resolved.version ?? '확인 불가';            // 헤더·창에 보일 버전 (DB 버전 이름 기준)
  const [short, long] = modelHorizons();
  const minutes = model.debounceSteps * model.stepMinutes;   // 연속 판정에 걸리는 시간 (분)
  byId('header-model-version').textContent = model.version;

  // 지금 쓰는 모델: 한글 이름(고정) · DB 버전(서버) · 상태
  byId('model-name').textContent = model.name;
  byId('model-version').textContent = model.version;
  const listed = registryModel(resolved.version);   // 서버 목록의 이 버전 줄 (없으면 null)
  const isActive = typeof listed?.is_active === 'boolean' ? listed.is_active : model.isActive;
  byId('model-state').textContent = isActive ? '운영 중' : '비활성';
  byId('model-desc').replaceChildren(richText([`${model.stepMinutes}분마다 장비별로 `, [`향후 ${short}시간`], '·', [`향후 ${long}시간`], ' 안에 냉각 고장이 날 위험도를 계산합니다.']));
  // 버전이 화면 문구와 다른 예측 구간이거나 목록에 없으면 한 줄 알린다
  const notice = byId('model-notice');
  notice.hidden = true;
  notice.classList?.remove('is-info');   // 회색 안내(기록 없는 설비) 표시는 매번 지우고 다시 정한다
  if (resolved.how === 'unknown') {
    notice.textContent = '서버 기준값과 맞는 모델 정보를 찾지 못해 버전·성능을 비워 둡니다.';
    notice.hidden = false;
  } else if (!entry && !listed) {
    notice.textContent = '이 버전의 구성·성능 정보가 화면에 등록되지 않아 일부 값을 비워 둡니다.';
    notice.hidden = false;
  } else if ([short, long].join() !== SCREEN_HORIZONS.join()) {
    notice.textContent = `이 버전은 ${short}시간·${long}시간 예측 모델입니다. 화면의 '${SCREEN_HORIZONS[0]}시간·${SCREEN_HORIZONS[1]}시간' 문구와 예측 구간이 다릅니다.`;
    notice.hidden = false;
  }
  // 설비별 버전 안내 (서버 active_tools · available_tools · tool_count)
  //  - active_tools    : 이 시점에 이 버전 예측 기록이 있는 설비 수
  //  - available_tools : 이 시점에 예측 기록이 있는 설비 수 (버전 무관)
  //  - tool_count      : 전체 설비 수
  // 기록이 아직 없는 설비(재생 초반 등)는 '다른 버전'이 아니므로 경고하지 않고, 기록이 있는데 다른 버전인 설비가 있을 때만 노란 경고를 띄운다.
  const activeTools = num(listed?.active_tools);
  const availableTools = num(listed?.available_tools);
  const toolCount = num(listed?.tool_count);
  if (listed?.is_active && activeTools !== null && toolCount !== null) {
    // available_tools 를 주지 않는 옛 서버면 기록 있는 설비 수를 알 수 없으므로 전체 설비 수로 본다 (예전 동작과 같음)
    const withData = availableTools ?? toolCount;
    if (activeTools > 0 && activeTools < withData) {
      const mixed = `기록이 있는 설비 ${withData}대 중 ${activeTools}대가 이 버전을 쓰고, 나머지 ${withData - activeTools}대는 다른 버전 값입니다.`;
      notice.textContent = notice.hidden ? mixed : `${notice.textContent} ${mixed}`;
      notice.hidden = false;
    } else if (notice.hidden && availableTools !== null && availableTools < toolCount) {
      // 다른 경고가 없을 때만 회색 한 줄로 알린다 (경고가 아니라 이 시점 데이터 범위 안내)
      notice.textContent = `이 시점에 예측 기록이 있는 설비는 ${toolCount}대 중 ${availableTools}대입니다. 나머지 설비는 아직 기록이 없습니다.`;
      notice.classList?.add('is-info');
      notice.hidden = false;
    }
  }
  // 경보 기준 문장의 기준값: 서버 목록 값이 있으면 그 값(%), 없으면 예측 응답에서 받은 값
  const ruleLimits = num(listed?.thr_p1) !== null && num(listed?.thr_p2) !== null
    ? { six: listed.thr_p1 * 100, day: listed.thr_p2 * 100 } : demo.limits;

  // 경보 기준: 운영자가 읽는 문장 4줄
  const rules = [
    ['priority', '우선 점검', [`${short}시간 위험도가 `, [riskText(ruleLimits.six)], ' 이상으로 ', [`${minutes}분`], `(${model.debounceSteps}회 연속) 이어질 때`]],
    ['watch', '관찰', [`${long}시간 위험도가 `, [riskText(ruleLimits.day)], ' 이상으로 ', [`${minutes}분`], ' 이어질 때 · 고압 재가동 규칙(R2·R4)에 걸릴 때']],
    ['etc', '재알림 억제', ['한 번 울린 경보는 ', [`${model.cooldownHours}시간`], ' 동안 다시 울리지 않습니다']],
    ['etc', '대기', [`최근 ${model.freshMinutes}분 안에 기록이 없는 장비는 판단하지 않고 대기로 표시합니다`]]
  ];
  byId('model-rules').replaceChildren(...rules.map(([kind, label, parts]) => {
    const item = element('li');
    const tagCell = element('span');
    tagCell.append(element('span', `model-tag model-tag-${kind}`, label));
    item.append(tagCell, richText(parts));
    return item;
  }));

  // 상세 보기: 판정 세부 · 모델 구성
  const exact = exactThresholds();
  fillFacts(byId('model-detail-rules'), [
    ['정밀 기준값', element('span', 'mono', `${short}시간 ${exact.six} · ${long}시간 ${exact.day}`)],
    ['오경보 예산', entry?.falseAlarmBudget ?? '—'],
    [`${long}시간 → ${short}시간 승격`, model.p1Escalation ? `사용 (관찰 중 ${short}시간 기준을 넘으면 우선 점검으로)` : '사용 안 함'],
    ['고압 재가동 규칙', model.pressureRules.join(' · ')]
  ]);
  const f2 = modelMetrics()?.f2;
  const dbName = listed?.display_name ?? modelServer?.active?.model_name ?? null;
  // 승격 판정 (서버 gate_verdict · gate.reason)
  const verdict = listed ? ({ promote: '통과', hold: '보류(거절)' }[listed.gate_verdict] ?? (listed.gate_verdict || '판정 없음')) + (listed.gate?.reason ? ` · ${listed.gate.reason}` : '') : null;
  const howText = { registry: '서버 모델 목록의 운영 버전 (/api/v1/models active_version)', db: 'DB models 테이블', api: '서버 예측 응답의 버전 이름 (model_version)', tools: '서버 설비 목록 응답의 버전 이름 (/api/tools model_version)', threshold: '경보 기준값으로 판별 (서버가 버전 이름을 주지 않음)', example: '예시 데이터', unknown: '확인 불가' }[resolved.how];
  fillFacts(byId('model-detail-config'), [
    ['버전 확인 방법', howText],
    ...(dbName ? [['DB 모델 이름', element('span', 'mono', dbName)]] : []),   // 서버 목록 display_name, 없으면 DB models.model_name
    ...(verdict ? [['승격 판정', verdict]] : []),
    ...(listed?.status ? [['등록 상태', listed.status]] : []),
    ['F2 점수', Number.isFinite(f2) ? `${f2.toFixed(3)} (포착률에 무게를 둔 종합 점수, 0~1)` : '—'],
    ['모델 구성', entry?.structure ?? '—'],
    ['입력 피처', entry?.features ?? '—'],
    ['평가 데이터', evalWindowText(listed) ?? entry?.evalScope ?? '—']
  ]);
}

const modelDialog = byId('model-dialog');
