/*
 * dashboard/index.html의 '예측 모델 정보' 창(#model-dialog) 안 모델 버전 표 · 전환/롤백/강제 전환 (PostgreSQL 레지스트리).
 * dashboard/css/mlops-panel.css와 dashboard/js/mlops-panel.js 연결 2줄로 붙인다.
 * - 조회: GET /api/v1/models?replay_minutes=<재생 시각> (core api/app/routers/mlops.py)
 * - 전환: POST /api/v1/models/{버전}/activate { replay_minutes, reason, force }
 *   → 재생 시각의 다음 순간부터 설비별 교대 기록(model_deployments)이 바뀐다. 그 이전 그래프는 그대로, 이후는 새 버전 값.
 *   전환 토큰은 화면에 없다. 배포 Nginx 가 서버 환경변수로 붙인다(deploy/nginx.conf.template).
 * - 쓰기는 같은 출처(배포 Nginx·로컬 compose)이고 core 가 control_enabled=true 일 때만. :8001 읽기 중계·다른 출처는 조회 전용.
 * - 전환 뒤에는 api-adapter.js 의 reloadAfterModelChange() 로 화면 전체를 새 교대 기록으로 다시 받는다.
 * 헤더 아래 운영 지표 줄(.mlops-strip)은 2026-12-08 화면에서 뺐다. 원본은 로컬 전용 legacy/removed-cards/mlops-strip/ 에만 있다 (저장소에는 없음).
 */
(() => {
  'use strict';
  const params = new URLSearchParams(location.search);
  // ?api_base=가 우선이다. 배포(Nginx, 포트 없는 http 출처)에서는 같은 출처, 그 밖(file://·포트 지정 로컬)은 읽기 전용 :8001.
  // 배포 판정은 api-adapter.js 와 같다.
  const localHost = host => ['127.0.0.1', 'localhost', '[::1]'].includes(host);
  const servedByDeploy = /^https?:$/.test(location.protocol) && !(localHost(location.hostname) && location.port !== '');
  const defaultBase = servedByDeploy ? location.origin : 'http://127.0.0.1:8001';
  let base;
  try {
    base = new URL(params.get('api_base') || defaultBase, location.href);
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) return;
    base.search = ''; base.hash = '';
    base.pathname = base.pathname.replace(/\/$/, '');
  } catch { return; }
  const proxyReadOnly = localHost(base.hostname) && base.port === '8001';
  // 같은 출처일 때만 쓴다 (다른 출처는 CORS·토큰 문제로 조회만). :8001 중계는 GET 만 전달한다.
  const sameOrigin = /^https?:$/.test(location.protocol) && base.origin === location.origin;
  let live = false, busy = false, controlEnabled = false, models = [], panel, notice, asOfText = '';
  const writable = () => sameOrigin && !proxyReadOnly && controlEnabled;

  const fixed = (value, digits = 2) => typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '—';
  const percent = value => typeof value === 'number' && Number.isFinite(value) ? fixed(value * 100, 1) + '%' : '—';
  const node = (tag, text, className) => {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  };
  const replayMinutes = () => {
    const minutes = window.wafersApi?.minutes;
    return Number.isInteger(minutes) && minutes >= 0 ? minutes : null;   // null = 마지막 시점
  };

  const ERRORS = {
    promotion_gate_rejected: '승격 판정을 통과하지 못한 버전입니다. 사유를 입력해 강제 전환하세요.',
    reason_required_for_force: '강제 전환에는 사유가 필요합니다.',
    model_not_available_at_replay: '이 재생 시각에는 아직 학습되지 않은 버전입니다 (미래 모델).',
    already_active: '이미 이 시각에 운영 중인 버전입니다.',
    model_version_not_registered: 'DB 에 등록되지 않은 버전입니다.',
    no_predictions: 'DB 에 예측 데이터가 없습니다.',
    mlops_control_disabled: '서버에서 모델 전환이 꺼져 있습니다.',
    invalid_control_token: '모델 전환 권한을 확인하지 못했습니다.',
    invalid_model_version: '버전 이름 형식이 올바르지 않습니다.'
  };

  async function request(path, payload) {
    // 조회/제어 요청의 대기 시간을 제한한다. 오류는 호출부가 안내 문구로 처리한다.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), payload === undefined ? 8000 : 30000);
    try {
      const response = await fetch(base.href.replace(/\/$/, '') + path, {
        method: payload === undefined ? 'GET' : 'POST', cache: 'no-store',
        credentials: 'same-origin', signal: controller.signal,
        headers: payload === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: payload === undefined ? undefined : JSON.stringify(payload)
      });
      let body;
      try { body = await response.json(); } catch { throw new Error(`응답 형식을 확인해 주세요 (${response.status}).`); }
      if (!response.ok) {
        const detail = typeof body?.detail === 'string' ? body.detail : '';
        throw new Error(ERRORS[detail] || (response.status === 403 && !detail ? '이 주소에서는 변경할 수 없습니다.' : `API 요청 실패 (${response.status}${detail ? ` · ${detail}` : ''})`));
      }
      return body;
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('서버 응답이 늦습니다. 잠시 뒤 다시 시도해 주세요.');
      throw error;
    } finally { clearTimeout(timer); }
  }

  // 버전 한 줄의 상태·버튼 결정 (서버가 준 can_activate·can_rollback·requires_force·available_tools 를 그대로 따른다)
  function rowState(model) {
    const trained = (model.available_tools ?? 0) > 0;
    if (model.is_active) return { status: '운영 중', action: null, label: '운영 중' };
    if (!trained) return { status: '학습 전', action: null, label: '학습 전', why: model.blocked_reason || '재생 시각에 아직 학습되지 않은 버전입니다' };
    if (model.can_rollback) return { status: '직전 운영', action: 'rollback', label: '롤백' };
    // 판정 '미통과' 버전은 서버가 can_activate 를 줘도 '후보 (판정 통과)'로 적지 않는다 (판정 칸과 모순 · 2026-12-10)
    const rejected = model.gate_verdict === 'hold' || model.status === 'rejected';
    if (rejected && (model.can_activate || model.requires_force)) return { status: '승격 미통과', action: 'force', label: '강제 전환', why: model.blocked_reason || '승격 판정을 통과하지 못한 버전입니다' };
    if (rejected) return { status: '승격 미통과', action: null, label: '전환 불가', why: model.blocked_reason };
    // 판정을 거친(통과) 버전만 '판정 통과', 첫 학습 기준 버전은 그냥 '후보'
    if (model.can_activate) return { status: model.gate_verdict === 'promote' ? '후보 (판정 통과)' : '후보', action: 'activate', label: '전환' };
    if (model.requires_force) return { status: model.status === 'rejected' ? '승격 미통과' : '후보 (미판정)', action: 'force', label: '강제 전환', why: model.blocked_reason };
    return { status: model.status || '—', action: null, label: '전환 불가', why: model.blocked_reason };
  }

  // 서버 표시 이름 'cooling_early_warning (3h·12h)' → 'cooling_early_warning · 3·12시간 예측'. 영문 약어 대신 우리말 예측 구간으로 적는다 (값은 서버 그대로)
  function horizonName(name) {
    const match = /^(.*?)\s*\((\d+)h·(\d+)h\)\s*$/.exec(name || '');
    if (!match) return name;
    const [, base, short, long] = match;
    return `${base} · ${short}·${long}시간 예측`;
  }

  // 서버 메모 'cycle 0' → '첫 학습', 'cycle 2' → '재학습 2회' (영문 약어 대신 · 2026-12-10)
  function cycleText(note) {
    const match = /^cycle\s*(\d+)$/i.exec(String(note ?? '').trim());
    if (!match) return note;
    return match[1] === '0' ? '첫 학습' : `재학습 ${match[1]}회`;
  }

  function verdictText(model) {
    if (model.gate_verdict === 'promote') return '통과';
    if (model.gate_verdict === 'hold') return '미통과';   // 용어 정리 16: 거절 → 미통과
    return model.cycle === 0 || model.parent_version == null ? '기준' : '미판정';
  }

  function render(result, isLive, error) {
    live = isLive;
    models = result?.models || [];
    controlEnabled = Boolean(result?.control_enabled);
    panel.dataset.mode = isLive ? 'live' : 'fallback';
    // 모델 목록을 못 받으면(404·예시 모드 등) 빈 표와 오류 문구 대신 버전 표 묶음을 통째로 숨긴다. 원인은 콘솔에만 (2026-12-10)
    panel.hidden = !isLive;
    if (!isLive && error) console.warn('[mlops-panel] 모델 목록 조회 실패:', error);
    const minutes = replayMinutes();
    asOfText = isLive ? (minutes === null ? '마지막 시점' : `재생 ${minutes.toLocaleString('ko-KR')}분 시점`) : '';
    panel.querySelector('[data-scope]').textContent = isLive
      ? `기준: ${asOfText} · 지표는 각 버전의 판정 평가 구간, 모듈 20개 기준`
      : '';
    panel.querySelector('[data-mode]').textContent = !isLive ? ''
      // 읽기 전용 중계(:8001)·다른 출처 API 는 조회만 된다. 화면에는 주소·서버 설정 이름 없이 한 줄로 알린다
      : (proxyReadOnly || !sameOrigin) ? '이 화면에서는 조회만 됩니다. 버전 전환은 배포된 대시보드에서 합니다.'
      : !controlEnabled ? '서버에서 모델 전환이 꺼져 있어 조회만 됩니다.'
      : '전환은 지금 재생 시각의 다음 순간부터 적용됩니다 (재생을 진행하면 그래프에 나타남). 그 이전 그래프·경보는 그대로 남습니다.';
    const tbody = panel.querySelector('tbody');
    tbody.replaceChildren();
    for (const model of models) {
      const state = rowState(model);
      const row = node('tr');
      const identity = node('td', model.version);
      identity.append(node('small', [horizonName(model.display_name), cycleText(model.note)].filter(Boolean).join(' · ')));
      const status = node('td', state.status);
      // 운영 중 설비 수: 분모는 이 시점에 기록이 있는 설비(available_tools). 기록 없는 설비가 있으면 '(기록 n/전체)'를 덧붙인다
      if (model.is_active && model.tool_count) {
        const withData = model.available_tools ?? model.tool_count;   // available_tools 가 없는 옛 서버는 전체 설비 수로 본다
        const coverage = withData < model.tool_count ? ` (기록 ${withData}/${model.tool_count})` : '';
        status.append(node('small', `모듈 ${model.active_tools}/${withData}개${coverage}`));
      }
      const verdict = node('td', verdictText(model));
      // 서버 사유의 재현율·퇴행·20대는 화면 용어(포착률·하락·모듈 20개)로 바꿔 보여 준다 (model-info.js plainGateReason)
      if (model.gate?.reason) { const reason = plainGateReason(model.gate.reason); verdict.title = reason; verdict.append(node('small', reason)); }
      row.append(identity, status, node('td', `${percent(model.recall)} / ${fixed(model.f2, 3)}`), node('td', fixed(model.fa_per_tool_week, 2)), verdict);
      const action = node('td');
      const button = node('button', state.label, 'mlops-button');
      button.type = 'button';
      button.disabled = busy || !live || !writable() || !state.action;
      button.title = state.why || (!writable() ? panel.querySelector('[data-mode]').textContent : `${model.version} ${state.label}`);
      if (state.action) button.addEventListener('click', () => confirmActivation(model, state.action));
      action.append(button);
      if (state.why && !model.is_active) action.append(node('small', state.why));
      row.append(action); tbody.append(row);
    }
  }

  async function refresh() {
    try {
      if (params.get('api') === 'off') throw new Error('예시 모드(?api=off)');
      const minutes = replayMinutes();
      const result = await request('/api/v1/models' + (minutes === null ? '' : `?replay_minutes=${minutes}`));
      if (!Array.isArray(result.models)) throw new Error('응답에 models 가 없음');
      render(result, true);
      publish(result);
    } catch (error) {
      render(null, false, error.message);
      publish(null);
    }
  }

  // 받은 모델 목록을 모델 정보 창(model-info.js)과 나눠 쓴다. 실패하면 null → 창은 고정 목록(model-catalog.js)을 예비로 쓴다
  function publish(result) {
    window.wafersModelRegistry = result;
    document.dispatchEvent(new CustomEvent('wafers-models:ready', { detail: result }));
  }

  function confirmActivation(model, kind) {
    // 확인창을 여는 것만으로는 변경하지 않는다. 확인 버튼을 누른 뒤에만 POST 를 보낸다.
    if (!live || !writable() || busy || !/^[A-Za-z0-9._-]{1,64}$/.test(model.version)) return;
    const force = kind === 'force';
    const dialog = node('dialog', undefined, 'mlops-confirm');
    dialog.setAttribute('aria-labelledby', 'mlops-confirm-title');
    const title = node('h2', kind === 'rollback' ? `${model.version} 로 롤백할까요?` : force ? `${model.version} 를 강제 전환할까요?` : `${model.version} 로 전환할까요?`);
    title.id = 'mlops-confirm-title';
    dialog.append(title, node('p', `${asOfText}의 다음 순간부터 모든 설비(학습된 설비만)에 적용합니다. 그 이전 기록은 바뀌지 않습니다.`));
    if (model.gate?.reason) dialog.append(node('p', `승격 판정: ${verdictText(model)} — ${plainGateReason(model.gate.reason)}`));
    let reasonBox = null;
    if (force) {
      dialog.append(node('p', '판정을 통과하지 못한 버전입니다. 전환 사유를 남겨야 합니다 (감사 이력에 기록).'));
      reasonBox = node('textarea', undefined, 'mlops-reason');
      reasonBox.maxLength = 512; reasonBox.rows = 3; reasonBox.required = true;
      reasonBox.placeholder = '예: 시연 — 재학습 모델 동작 확인용 강제 전환';
      reasonBox.setAttribute('aria-label', '강제 전환 사유');
      dialog.append(reasonBox);
    }
    const actions = node('div', undefined, 'mlops-confirm-actions');
    const cancel = node('button', '취소', 'mlops-button');
    cancel.type = 'button'; cancel.addEventListener('click', () => dialog.close());
    const submit = node('button', kind === 'rollback' ? '확인 · 롤백' : force ? '확인 · 강제 전환' : '확인 · 전환', 'mlops-button');
    submit.type = 'button';
    const syncSubmit = () => { submit.disabled = busy || (force && !reasonBox.value.trim()); };
    reasonBox?.addEventListener('input', syncSubmit);
    syncSubmit();
    submit.addEventListener('click', async () => {
      if (busy) return;
      const reason = reasonBox ? reasonBox.value.trim() : `대시보드 ${kind === 'rollback' ? '롤백' : '전환'} (${asOfText})`;
      if (force && !reason) return;
      busy = true; submit.disabled = true; cancel.disabled = true;
      try {
        const minutes = replayMinutes();
        const result = await request(`/api/v1/models/${encodeURIComponent(model.version)}/activate`,
          { ...(minutes === null ? {} : { replay_minutes: minutes }), reason, force });
        const skipped = result.skipped_tools?.not_trained_yet?.length ?? 0;
        notice.textContent = `${result.active_version} ${result.action === 'rollback' ? '롤백' : '전환'} 완료 · 모듈 ${result.switched_tools?.length ?? 0}개 적용`
          + (skipped ? ` · 학습 전 ${skipped}대 제외` : '')
          + ' · 지금 시각의 다음 순간부터 적용되므로, 재생을 진행하면 그래프에 전환 지점과 새 버전 값이 나타납니다';
        dialog.close();
        await window.wafersApi?.reloadAfterModelChange?.();
      } catch (error) {
        notice.textContent = error.message || '요청을 완료하지 못했습니다.';
        dialog.close();
      } finally { busy = false; await refresh(); }
    });
    actions.append(cancel, submit); dialog.append(actions);
    dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    dialog.addEventListener('close', () => { dialog.remove(); panel.querySelector('button:not(:disabled)')?.focus(); }, { once: true });
    document.body.append(dialog); dialog.showModal(); (reasonBox ?? cancel).focus();
  }

  function mount() {
    // 이미 패널이 있으면 중복 삽입하지 않는다. 기존 모델 대화상자와 화면 테마를 재사용한다.
    // 간소화된 모델 정보 창에서는 '상세 보기' 안 자리(#model-registry-slot)에 넣는다. 자리가 없으면 본문 맨 앞.
    const body = document.querySelector('#model-dialog .model-dialog-body');
    const slot = document.getElementById('model-registry-slot');
    if (!body || document.getElementById('mlops-models')) return;
    panel = node('section', undefined, 'mlops-panel'); panel.id = 'mlops-models';
    panel.innerHTML = '<h3>모델 버전 · 전환/롤백</h3>' +
      '<p>등록된 버전입니다. 화면 그래프·경보는 각 시각에 운영 중인 버전의 값을 이어 붙여 보여 줍니다.</p>' +
      '<p class="mlops-source" data-scope></p>' +
      '<p data-mode></p><div class="mlops-table-wrap"><table class="mlops-table">' +
      '<caption class="sr-only">등록 모델 버전과 승격 판정</caption><thead><tr><th>버전</th><th>상태</th>' +
      '<th>포착률 / F2</th><th>오경보/주</th><th>판정</th><th>제어</th></tr></thead><tbody></tbody></table></div>';   // 용어를 모델 창 첫 화면(포착률·오경보)과 통일
    notice = node('p', '', 'mlops-message'); notice.setAttribute('role', 'status');
    panel.append(notice);
    if (slot) slot.replaceWith(panel); else body.prepend(panel);
    // 재생 시각이 바뀌면 전환 가능 여부도 바뀌므로 모델 창을 열 때마다 다시 조회한다
    document.getElementById('model-open')?.addEventListener('click', () => { if (!busy) { notice.textContent = ''; refresh(); } });
    // 재생 시점이 바뀌면(처음 불러오기·재생·이동) 운영 중 버전이 달라질 수 있으므로 목록을 다시 받는다.
    // 예전에는 창을 열 때만 다시 받아, 헤더 버전이 이전 시점 값(v1.0)에 머물렀다. 재생 중 요청이 몰리지 않게 마지막 이동 후 0.8초 뒤 한 번만
    // 재생 틱(1초)이 0.8초보다 길어 재생 중에는 매 틱 받게 됐다 → 재생 중에는 3초에 한 번까지만 받고, 멈추면 마지막 시점으로 한 번 더 받는다
    // (2026-12-14 50명 동시 재생 부하 테스트: 이 요청이 재생 중 요청의 약 1/3. 헤더 버전은 최대 3초 늦게 따라감)
    const SEEK_REFRESH_DELAY_MS = 800;
    const SEEK_REFRESH_MIN_GAP_MS = 3000;
    let seekTimer = null, lastSeekRefresh = 0;
    const refreshSoon = () => {
      clearTimeout(seekTimer);
      const wait = Math.max(SEEK_REFRESH_DELAY_MS, lastSeekRefresh + SEEK_REFRESH_MIN_GAP_MS - Date.now());
      seekTimer = setTimeout(() => { if (!busy) { lastSeekRefresh = Date.now(); refresh(); } }, wait);
    };
    document.addEventListener('wafers-api:ready', refreshSoon);
    document.addEventListener('wafers-api:seek', refreshSoon);
    refresh();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
})();
