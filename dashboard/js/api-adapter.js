/*
 * 2안 서버 조회 연결 층
 * ------------------------------------------------------------
 * - 화면 데이터는 GET으로 읽는다. 정비 기록 추가 함수(createMaintenanceLog, POST)는 남아 있지만 지금 화면은 부르지 않는다
 *   (조치 기록은 브라우저에만 저장). 쓰기는 배포 Nginx(같은 출처, 팀 내부 접근 전제로 POST·PUT·DELETE 허용)
 *   또는 이 PC의 로컬 시험 API(http://127.0.0.1:8100)일 때만 보낸다 (canWrite). 읽기 전용 중계(8001)·다른 주소에는 보내지 않는다.
 * - 모델 버전 전환은 mlops-panel.js 가 하고, 전환 뒤 reloadAfterModelChange() 로 화면을 다시 받는다.
 * - 정비 기록 수정·삭제, 경보 확인, 결재 처리는 계속 예시 모드(브라우저 저장)로 동작한다.
 * - 화면 파일(dashboard/index.html)은 이 파일이 없어도 그대로 예시 데이터로 동작한다.
 *   지우는 법: 이 파일 삭제 + index.html 의 <script src="./js/api-adapter.js"> 한 줄 삭제.
 * - 주소 바꾸기: 아래 DEFAULT_API_BASE 한 곳만 고친다 (또는 화면 주소에 ?api_base=...).
 *   기본값: 배포(Nginx)에서는 같은 출처, 로컬(file://·포트 지정)에서는 이 PC의 읽기 전용 중계.
 * - 끄기: 주소 뒤에 ?api=off 를 붙이면 서버를 부르지 않고 예시 데이터로 연다.
 * - 재생 시점: 재생 막대(replay-bar.js)가 seek(분)으로 바꾼다. ?replay=2880 처럼 주소로 정할 수도 있다
 *   (없으면 시연 시작 시점 START_AT = 2019.03.08 01:10 KST 에서 연다. 경보가 있는 때 · 용어 정리 29, 2026-12-11).
 */
(() => {
  'use strict';

  // ===== 설정 (여기 한 곳만 고친다) =====
  // 브라우저가 메인 서버(http://3.38.6.8:8000)를 직접 부르면 CORS에 막힌다. 그래서 출처에 따라 기본 주소를 고른다.
  // - 배포(EC2 Nginx: http://<EC2_IP>/ 처럼 포트 없이 열림): 화면과 같은 출처(location.origin).
  //   Nginx 가 /api/·/health 를 core(api:8000)로 GET만 전달하므로 CORS 가 생기지 않는다.
  // - 로컬 개발(file:// 로 열거나 localhost:8780 처럼 포트를 붙인 정적 서버): 이 PC의 읽기 전용 중계
  //   (proxy/readonly_proxy.py, GET만 전달). 중계는 start_board.bat 로 켠다.
  // 이번에만 다른 주소를 쓰려면 화면 주소 뒤에 ?api_base=<주소> 를 붙인다.
  const LOCAL_PROXY_BASE = 'http://127.0.0.1:8001';
  const isLocalHostName = host => ['127.0.0.1', 'localhost', '[::1]'].includes(host);
  const servedByDeploy = /^https?:$/.test(location.protocol) && !(isLocalHostName(location.hostname) && location.port !== '');
  const DEFAULT_API_BASE = servedByDeploy ? location.origin : LOCAL_PROXY_BASE;
  const HEALTH_TIMEOUT_MS = 4000;   // 서버 살아 있는지 확인 대기 시간
  const REQUEST_TIMEOUT_MS = 8000;  // 그 밖의 조회 대기 시간
  const TREND_HOURS_DEFAULT = 12;   // 추이 그래프 구간 기본값. 실제 값은 board-utils.js 의 CHART_HOURS (서버 (as_of-12h, as_of] 10분 칸 72개)
  // 화면 파일(board-utils.js)이 이 파일보다 늦게 읽히므로 부를 때마다 CHART_HOURS 를 읽는다
  const trendHours = () => (typeof CHART_HOURS === 'number' ? CHART_HOURS : TREND_HOURS_DEFAULT);
  const TREND_STEP_MINUTES = 10;    // 모델 예측 간격(10분)으로 받아 연속 초과 횟수를 세고, 그래프에는 1시간 간격만 쓴다

  const params = new URLSearchParams(location.search);
  const enabled = params.get('api') !== 'off';            // ?api=off 이면 서버를 부르지 않음
  const replay = params.get('replay');                     // 재생 분 (선택)
  const API_BASE = params.get('api_base') || DEFAULT_API_BASE;   // ?api_base= 로 잠깐 바꿔 볼 수 있음
  const isThisPc = /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(API_BASE);      // 이 PC 안의 주소인지
  const isLocalProxy = isThisPc && new URL(API_BASE).port === '8001';                        // 이 PC의 읽기 전용 중계(8001)를 쓰는지
  // 그 밖의 이 PC 주소(예: http://127.0.0.1:8100)는 wafers-core 로컬 시험 API (run_local.bat).
  // 쓰기(정비 기록 추가) 허용 = 이 PC의 로컬 시험 API(8100) 또는 배포 화면(같은 출처, 아래 sameOriginDeploy). 읽기 전용 중계(8001)·다른 주소로는 쓰지 않는다.
  const LOCAL_API_PORT = '8100';
  const localTestApi = /^http:\/\/(127\.0\.0\.1|localhost):8100\/?$/.test(API_BASE) && new URL(API_BASE).port === LOCAL_API_PORT;
  // 배포 Nginx(같은 출처)는 팀 내부 접근 전제로 쓰기를 허용한다. 외부 공개 전에는 deploy/nginx.conf.template 와 함께 다시 잠근다
  const sameOriginDeploy = servedByDeploy && new URL(API_BASE, location.href).origin === location.origin;
  const canWrite = enabled && (localTestApi || sameOriginDeploy);

  // 원래 앱의 부위 이름 → 절면도(v3) 부품 키 (legacy/app/web/assets/lab-fleet.js SUBSYSTEM_PART 와 같은 표)
  const SUBSYSTEM_PART = {
    '진공·가스 계통 변동이상': 'gauge',
    '연속 고부하·소모품/PM 경과': 'source',
    '냉각압력 PM기준 드리프트': 'sensor',
    '냉각유량 변동·제어이상': 'flow',
    '회전 기구부 변동이상': 'holder',
    '최근 고장 재발이력': 'sensor'
  };
  // 서버 상태값 → 2안 상태값. 서버 hold(판단 보류·비가동)는 2안의 '대기(idle)'로 보여준다.
  const STATUS_MAP = { normal: 'normal', watch: 'watch', priority: 'priority', hold: 'idle' };
  // 정비 기록 종류 → 화면 제목 (2안 작성 양식의 이름과 같게)
  const LOG_TYPE_LABELS = { depart: '정비 출발', arrive: '현장 도착', inspect: '점검·조치 중', done: '조치 완료', other: '기타' };

  // 화면에 보여줄 상태 (window.wafersApi.state 로도 확인 가능)
  const state = { mode: enabled ? 'pending' : 'off', base: API_BASE, error: null, warnings: [] };

  // ===== 변환 함수 =====

  // 0~1 확률 → 화면 퍼센트(소수 1자리). null·빈 값은 null 로 둔다.
  function toPercent(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    if (!Number.isFinite(number)) return null;
    if (number > 1) {
      // 명세는 0~1 이다. 1을 넘으면 이미 퍼센트로 온 것으로 보고 그대로 쓴다 (콘솔에 경고).
      console.warn('[api-adapter] 확률 값이 1보다 큼, 퍼센트로 간주:', value);
      return Math.round(number * 10) / 10;
    }
    return Math.round(number * 1000) / 10;   // 0.447 → 44.7
  }

  // ISO 시각(UTC 등) → 2안 형식 KST 문자열 'YYYY-MM-DDTHH:MM:SS+09:00'. 화면 dateText()가 앞 16자를 잘라 쓰기 때문.
  function toKst(value) {
    if (!value) return null;
    const ms = Date.parse(value);
    if (!Number.isFinite(ms)) return null;
    return new Date(ms + 9 * 3600000).toISOString().slice(0, 19) + '+09:00';   // UTC에 9시간 더한 뒤 표기만 +09:00
  }

  // 경보 등급(P1_new 등) → 화면 제목과 예측 구간
  // 고압 재가동 규칙 경보(PRESSURE_HIGH_R2·R4)는 3시간·12시간 확률 예측 경보가 아니다 → horizon 'rule' 로 따로 둔다
  // (wafers-core api/app/fleet_state.py RULE_TIERS). 이 경보에는 '당시 n시간 위험도(%)'를 붙이지 않는다
  function tierInfo(tier) {
    const text = String(tier ?? '');
    const rule = /^PRESSURE_HIGH_(R\d+)$/.exec(text)?.[1];   // 'PRESSURE_HIGH_R2' → 'R2'
    if (rule) return { horizon: 'rule', rule, title: `고압 규칙 경보 ${rule} 발령` };
    // 시간 이름은 예측 구간(board-utils.js HORIZON_HOURS: 3·12시간)을 따른다
    const hours = typeof HORIZON_HOURS === 'object' ? HORIZON_HOURS : { six: 3, day: 12 };
    if (text.startsWith('P2')) return { horizon: 'day', title: `${hours.day}시간 위험 경보 발령` };
    return { horizon: 'six', title: `${hours.six}시간 위험 경보 발령` };   // P1 또는 알 수 없으면 짧은 구간으로
  }

  // /api/tools 의 장비 1대 → 2안 모듈 모양 { id, status, six, day, alarm, alarmState, ... }
  function toModule(tool) {
    const module = {
      id: tool.tool_id,
      status: STATUS_MAP[tool.status] ?? 'idle',          // 모르는 상태값은 대기로
      six: toPercent(tool.p1_prob),                         // 3시간 위험도 (%)
      day: toPercent(tool.p2_prob),                         // 12시간 위험도 (%)
      history: [],
      apiRaw: tool                                          // 원본 응답 (확인용)
    };
    const active = tool.active_alarm;
    if (active?.alarm_id != null) {
      const info = tierInfo(active.alarm_tier);
      const isRule = info.horizon === 'rule';
      module.alarm = {
        id: active.alarm_id,
        firedAt: toKst(active.fired_ts),
        // 화면 표기: 발령 당시 위험도 (P2 경보면 12시간 값). 고압 규칙 경보는 확률 경보가 아니므로 비운다 → '당시 n시간 %' 가 붙지 않음
        six: isRule ? null : toPercent(active.alarm_prob),
        horizon: info.horizon,                              // 이 경보의 예측 구간 (six = 3시간, day = 12시간, rule = 고압 규칙). 문구가 이 값을 따른다
        title: info.title,
        tier: active.alarm_tier
      };
      if (isRule) module.alarm.rule = info.rule;            // 'R2' / 'R4'
      // 경보 유지 종료 시각: P1 → 3시간 줄, P2 → 12시간 줄, 고압 규칙 → 규칙 줄(R2·R4 관찰)
      module.alarmState = isRule
        ? { [`${info.rule.toLowerCase()}ActiveUntil`]: toKst(active.active_until) }   // r2ActiveUntil / r4ActiveUntil
        : info.horizon === 'six'
          ? { p1ActiveUntil: toKst(active.active_until) }
          : { p2ActiveUntil: toKst(active.active_until) };
    }
    return module;
  }

  // 한 행의 값: fresh=false 행은 서버가 대기 중에 직전 값을 이어 쓴 것이라 실제 예측이 아니다 → 값 없음(null, 대기)으로 본다
  function pointValue(point, key) {
    return point?.fresh === false ? null : toPercent(point?.[key]);
  }

  // 같은 규칙의 원래 정밀도 0~1 확률 (연속 초과 판정용). % 반올림을 하지 않는다.
  function rawPointValue(point, key) {
    if (point?.fresh === false) return null;
    const value = point?.[key];
    const number = value === null || value === undefined || value === '' ? NaN : Number(value);
    return Number.isFinite(number) ? number : null;
  }

  // 예측 추이 응답 → 퍼센트 배열 (응답 간격 그대로). 빈 값(null)·fresh=false 행은 null 로 둔다.
  function toSeries(prediction, key) {
    const points = Array.isArray(prediction?.points) ? prediction.points : [];
    return points.map(point => pointValue(point, key));
  }

  // 예측 추이 응답 → 기준 시각(as_of)에 맞춘 고정 간격 칸 배열 (오래된 칸 → 최신 칸, 마지막 칸 = as_of).
  // 서버는 설비가 쉬던(대기) 구간을 행 누락 또는 fresh=false 행(값 이어 쓰기)으로 보낸다. 받은 순서대로 늘어놓으면
  // 선이 대기 구간을 건너 이어지고 시각도 밀린다. 그래서 시각으로 칸을 맞추고, 행이 없거나 값이 없거나 fresh=false 인 칸은 null 로 둔다.
  // valueOf: 칸 값 계산 함수 (기본 = 화면용 %, rawPointValue = 판정용 원래 확률)
  function toGrid(prediction, key, stepMinutes, valueOf = pointValue) {
    const points = Array.isArray(prediction?.points) ? prediction.points : [];
    const asOf = Date.parse(prediction?.as_of ?? '');
    if (!Number.isFinite(asOf)) return points.map(point => valueOf(point, key));    // 기준 시각을 모르면 예전처럼 받은 순서대로
    const hours = prediction?.hours ?? trendHours();
    // 서버 구간은 (as_of-12h, as_of] 라 시작 시각 칸은 오지 않는다 → 끝만 포함한 칸 수 (12시간 · 10분 → 72칸).
    // 첫 칸 = as_of-11h50m. 차트는 칸 간격(seriesStepMinutes)으로 x 위치를 계산하므로 왼쪽 끝 10분은 비워 둔다.
    const count = Math.round(hours * 60 / stepMinutes);
    const byMinute = new Map();                                      // 분 단위 시각 → 값
    points.forEach(point => {
      const time = Date.parse(point.ts ?? '');
      if (Number.isFinite(time)) byMinute.set(Math.round(time / 60000), valueOf(point, key));
    });
    return Array.from({ length: count }, (_, index) => {
      const minute = Math.round((asOf - (count - 1 - index) * stepMinutes * 60000) / 60000);
      return byMinute.get(minute) ?? null;                           // 행이 없으면(대기) null
    });
  }

  // 위험도 변화 카드용: 마지막 점부터 거꾸로 1시간마다 한 점씩 골라 시간 순으로 돌려준다 (12시간 · 10분 칸 → 12점, 1시간 간격)
  function toHourly(values, stepMinutes) {
    const every = Math.max(1, Math.round(60 / (stepMinutes || 60)));
    const picked = [];
    for (let index = values.length - 1; index >= 0; index -= every) picked.unshift(values[index]);
    return picked;   // null 칸(대기·값 없음)은 그대로 둔다
  }

  // 마지막부터 연속으로 기준 이상인 횟수 (최대 limit). 화면의 '기준 초과 n/2회' 표시에 쓴다.
  // 원래 정밀도 확률과 정확한 임계값(thr_p1·thr_p2)으로 비교한다 (소수 1자리 % 반올림은 표시 전용).
  function trailingOver(values, threshold, limit) {
    let count = 0;
    for (let index = values.length - 1; index >= 0 && count < limit; index -= 1) {
      if (!Number.isFinite(values[index]) || values[index] < threshold) break;
      count += 1;
    }
    return count;
  }

  // 정비 기록 1건 → 2안 기록 배열 [시각, 제목, 내용, 경보, 메타]
  function toHistory(log) {
    return [
      toKst(log.logged_at),
      LOG_TYPE_LABELS[log.log_type] ?? '기타',
      log.content ?? '',
      null,
      { operator: log.author ?? '', status: log.log_type === 'done' ? 'done' : 'progress', alarmId: log.alarm_id ?? null, serverLogId: log.log_id, logType: log.log_type ?? 'other' }
    ];
  }

  // 추이 응답의 경보 표시 → 기록 줄 (차트 경보 표시와 연결). 현재 활성 경보는 경보 객체를 붙인다.
  function toAlarmHistory(marker, module) {
    const isActive = module.alarm?.id === marker.alarm_id;
    const info = tierInfo(marker.alarm_tier);
    // 고압 규칙 경보: 확률(%) 대신 규칙 이름만 적는다
    const detail = info.horizon === 'rule' ? `고압 재가동 규칙 ${info.rule} · 경보 #${marker.alarm_id}`
      : isActive && Number.isFinite(module.alarm.six) ? `발령 당시 ${alarmHorizonText(module.alarm)} 위험도 ${module.alarm.six.toFixed(1)}%` : `경보 #${marker.alarm_id}`;
    return [toKst(marker.fired_ts), info.title, detail, isActive ? module.alarm : null, { operator: '시스템', kind: 'alarm', alarmId: marker.alarm_id }];
  }

  // 경보 상세 → 근거 창의 기여 요인 목록. 부위(subsystem) 집계를 먼저, 개별 요인(cause)을 뒤에 둔다.
  // 형식은 2안 demoFactors 와 같다: [방향 up/down, 이름, 설명, 절면도 부품 키(선택), 근거 창 요약용 원본 값(선택)]
  // 다섯 번째 값: 부위 { kind:'part', name, share, action } / 요인 { kind:'cause', share, value } (evidence.js 의 막대 요약이 쓴다)
  function toFactors(detail) {
    const subsystems = [...(detail?.subsystems ?? [])].sort((a, b) => (b.risk_share_pct ?? 0) - (a.risk_share_pct ?? 0));
    const causes = [...(detail?.causes ?? [])].sort((a, b) => (b.abs_share_pct ?? 0) - (a.abs_share_pct ?? 0));
    const fromSubsystems = subsystems.map(item => [
      'up',
      `의심 부위 · ${item.subsystem}`,
      `위험 비중 ${pctText(item.risk_share_pct)}${item.top_action ? ` · 권장 조치: ${item.top_action}` : ''}`,
      item.group === 'history' ? undefined : SUBSYSTEM_PART[item.subsystem],   // 이력 묶음은 절면도 위치가 없으므로 부품 키 없음
      { kind: 'part', name: item.subsystem, share: Number(item.risk_share_pct), action: item.top_action ?? '' }
    ]);
    const fromCauses = causes.map(item => [
      item.direction === 'protective' ? 'down' : 'up',     // risk → 위험 증가, protective → 위험 감소
      item.feature_kr,
      `기여 비중 ${pctText(item.abs_share_pct)}${item.feature_value != null ? ` · 값 ${item.feature_value}` : ''}`,
      undefined,
      { kind: 'cause', share: Number(item.abs_share_pct), value: item.feature_value }
    ]);
    return [...fromSubsystems, ...fromCauses];
  }

  function pctText(value) {
    return Number.isFinite(Number(value)) && value !== null ? `${Number(value).toFixed(1)}%` : '—';   // 비중은 이미 0~100
  }

  // ===== 조회 (GET 전용) =====

  function url(path, query = {}) {
    const target = new URL(path, API_BASE);
    Object.entries(query).forEach(([key, value]) => { if (value !== null && value !== undefined && value !== '') target.searchParams.set(key, value); });
    return target.toString();
  }

  // 유일한 서버 호출 함수. method 는 GET 으로 고정한다.
  async function getJson(path, query, timeoutMs = REQUEST_TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);   // 대기 시간 넘으면 취소
    try {
      const response = await fetch(url(path, query), { method: 'GET', cache: 'no-store', signal: controller.signal, headers: { Accept: 'application/json' } });
      if (response.status === 502 && isLocalProxy) throw new Error(`${path} 중계는 켜졌지만 메인 서버(3.38.6.8)에 닿지 못함 (502) · 서버 상태나 네트워크를 확인하세요`);
      if (!response.ok) {
        const kind = response.status >= 500 ? '서버 오류' : '요청 오류';   // 5xx: 서버 내부 문제, 4xx: 주소·값 문제
        throw Object.assign(new Error(`${path} ${kind}(${response.status})`), { httpStatus: response.status });
      }
      return await response.json();
    } catch (error) {
      if (error.name === 'AbortError') throw new Error(`${path} 응답 없음 (${timeoutMs / 1000}초)`);
      if (error instanceof TypeError) {
        // 중계 주소인데 닿지 않으면 중계가 꺼진 것 → 실행 방법을 알려 준다
        if (isLocalProxy) throw new Error(`${path} 중계에 연결 실패 · 중계(start_board.bat 또는 run_proxy.bat)를 먼저 실행하세요`);
        if (isThisPc) throw new Error(`${path} ${API_BASE} 에 연결 실패 · 로컬 API(wafers-core 의 run_local.bat)가 켜져 있는지 확인하세요`);
        throw new Error(`${path} 연결 실패 · 서버가 꺼졌거나 브라우저가 막음(CORS)`);
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  // ===== 모델 정보 창용 조회 (DB models · evaluation_metrics) =====
  // 로컬 시험 API(wafers-core api/app/routers/models.py)에만 있는 경로라, 실패해도 알림 줄에 올리지 않고 null 을 돌려준다.
  // 성능은 시험 구간 전체 20대 · 경보 통합(P1_OR_P2) 행만 쓴다 (화면 카드 4개와 같은 기준).
  async function loadModel() {
    // 서버 데이터로 열렸을 때만 묻는다. 예시 데이터로 떨어졌는데 모델만 서버 값이면 헤더 버전과 화면 데이터가 어긋난다
    if (!enabled || state.mode !== 'server') return null;
    try {
      const active = await getJson('/api/models/active');
      let metrics = [];
      try {
        const body = await getJson(`/api/models/${encodeURIComponent(active.model_version)}/metrics`,
          { eval_suite: 'test_70_100', subset: 'all_20', track: 'P1_OR_P2' });
        metrics = Array.isArray(body.metrics) ? body.metrics : [];
      } catch { /* 지표 경로가 없으면 성능은 고정값 */ }
      return { active, metrics };
    } catch {
      return null;   // 모델 경로가 없는 서버 (develop API·운영 중계 등)
    }
  }

  // ===== 화면 알림 줄 (불러오는 중 · 실패 · 일부 누락) =====
  let banner;
  function showBanner(tone, text) {
    if (!banner) {
      const style = document.createElement('style');
      style.textContent = `
        .api-banner { display: flex; align-items: center; gap: 10px; margin: 0; padding: 7px clamp(12px, 2vw, 24px); border-bottom: 1px solid var(--line, #333); font-size: 13px; color: var(--text, #ddd); background: var(--surface, #1b1f1a); }
        .api-banner[data-tone="loading"] { color: var(--muted, #aaa); }
        .api-banner[data-tone="error"] { color: var(--banner-error-text, #ffd2c7); background: var(--banner-error-bg, #3a1f1a); border-color: var(--banner-error-line, #6b3328); }
        .api-banner[data-tone="warn"] { color: var(--banner-warn-text, #f6e3a6); background: var(--banner-warn-bg, #2f2a16); border-color: var(--banner-warn-line, #5f5321); }
        .api-banner p { flex: 1 1 auto; min-width: 0; margin: 0; }
        .api-banner button { flex: none; min-height: 28px; padding: 2px 10px; border: 1px solid currentColor; border-radius: 3px; color: inherit; background: transparent; font: inherit; cursor: pointer; }`;
      document.head.append(style);
      banner = document.createElement('div');
      banner.className = 'api-banner';
      banner.setAttribute('role', 'status');
      const message = document.createElement('p');
      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = '닫기';
      close.addEventListener('click', () => { banner.hidden = true; });
      banner.append(message, close);
      const header = document.querySelector('body > header, header');
      if (header) header.after(banner); else document.body.prepend(banner);
    }
    banner.hidden = false;
    banner.dataset.tone = tone;
    banner.firstChild.textContent = text;
    banner.lastChild.hidden = tone === 'loading';   // 불러오는 중에는 닫기 버튼 숨김
  }

  // 헤더의 '예시 데이터' 표시를 바꾼다
  // data-source: example = 예시 데이터(경고색 배지, 알림 띠를 닫아도 남음 · D-06) / server = 서버 데이터 / pending = 연결 중(평소 모양)
  function setSourceLabel(text, title, source = text === '서버 데이터' ? 'server' : 'example') {
    const label = document.querySelector('.header-status-source');
    if (!label) return;
    label.textContent = text;
    label.title = title ?? '';
    label.dataset.source = source;
  }

  // 근거 창의 '예시' 문구를 서버 데이터용으로 바꾼다 (2안 화면 코드를 고치지 않기 위해 여기서 처리)
  function relabelEvidence() {
    const badge = document.querySelector('.evidence-sample');
    if (badge) badge.textContent = '서버 데이터';
    const note = document.getElementById('evidence-example-note');
    if (!note) return;
    const fix = () => {
      const text = note.textContent;
      const next = text.includes('등록된 예시 요인이 없습니다') ? '이 예측 구간에는 서버 기여 요인이 없습니다. 경보가 발령된 모듈만 제공됩니다.'
        : text.includes('예시') ? '경보 상세 기준 부위별 비중과 요인입니다.' : text;
      if (next !== text) note.textContent = next;
    };
    new MutationObserver(fix).observe(note, { childList: true, characterData: true, subtree: true });
  }

  // ===== 불러오기: 2안의 demo·demoFactors 를 서버 값으로 바꿔 넣는다 =====
  // 재생 시점: null = 장비별 마지막 시점. 재생 막대(replay-bar.js)가 seek(분)으로 바꾼다.
  const REPLAY_KEY = 'wafers.option-2-split.replay';      // 재생 막대와 같이 쓰는 저장 키 (sessionStorage)
  const logCache = new Map();     // 정비 기록: 재생 시점과 무관하므로 처음 한 번만 받는다
  const alarmCache = new Map();   // 경보 상세: 경보 번호별로 한 번만 받는다
  let ctx = null;                 // { demo, demoFactors } (2안의 데이터 객체)
  let minutes = null;             // 현재 재생 시점 (분)
  let selectedId = null;          // 화면에서 고른 모듈
  let chain = Promise.resolve();  // 서버 조회를 한 번에 하나씩 처리하는 줄
  let pending = 0;                // 진행 중인 조회 수 (재생 막대가 틱을 건너뛸 때 확인)

  const replayQuery = m => (m === null || m === undefined ? {} : { replay_minutes: m });
  const predictionQuery = m => ({ hours: trendHours(), step_minutes: TREND_STEP_MINUTES, ...replayQuery(m) });

  // 조회 작업을 줄 세워 실행 (재생 중 모듈을 눌러도 순서가 꼬이지 않게)
  function enqueue(job) {
    pending += 1;
    const run = chain.then(job).finally(() => { pending -= 1; });
    chain = run.catch(() => {});
    return run;
  }

  // 지금 로그인의 시각(login.html 이 로그인마다 새로 남기는 at). 필터 상태 저장(board-state.js)과 같은 비교 기준
  function loginStamp() {
    try { return JSON.parse(sessionStorage.getItem(WAFERS_SESSION_KEY))?.at ?? null; } catch { return null; }
  }

  // 저장된 재생 상태 { minutes, speed, playing, login }. 다른 로그인에서 저장된 값(또는 없음)이면 빈 객체
  // → 로그인 직후에는 처음 시점부터, 같은 로그인 안의 새로고침(F5)은 저장된 위치를 이어 쓴다
  function loadReplayState() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(REPLAY_KEY));
      return saved && saved.login === loginStamp() ? saved : {};
    } catch {
      return {};
    }
  }

  // 시연 시작 시점 (KST). 로그인 직후든 새로고침(F5)이든 이 시점에서 연다 → 첫 화면에 경보가 있는 모듈이 보인다 (용어 정리 29)
  // 바꾸려면 이 값만 고친다. 데이터 범위 밖이면 가까운 끝(처음·마지막)으로 맞춘다
  const START_AT = '2019-03-08T01:10:00+09:00';
  async function savedReplayMinutes() {
    if (replay !== null && replay !== '') return Number(replay);          // 주소의 ?replay= 가 우선
    try {
      // 재생 시작점(replay_minutes=0)의 기준 시각과 재생 범위를 받아 START_AT 이 몇 분째인지 계산한다 (GET 2건)
      const [startBody, startSummary] = await Promise.all([
        getJson('/api/tools', { replay_minutes: 0 }),
        getJson('/api/fleet/summary', { replay_minutes: 0 })
      ]);
      const origin = Date.parse(startBody?.tools?.find(tool => tool?.as_of)?.as_of ?? '');   // 재생 시작점 시각 (모든 설비 같음)
      const target = Date.parse(START_AT);
      if (!Number.isFinite(origin) || !Number.isFinite(target)) return 0;   // 시각을 못 읽으면 예전처럼 맨 왼쪽
      const max = readMax(startSummary);
      const step = TREND_STEP_MINUTES;                                       // 예측 간격(10분) 칸에 맞춘다
      const minutes = Math.round((target - origin) / 60000 / step) * step;
      return Math.max(0, max === null ? minutes : Math.min(max, minutes));   // 범위 밖이면 끝으로
    } catch (error) {
      console.warn('[api-adapter] 시작 시점 계산 실패, 처음 시점에서 엽니다:', error);
      return 0;
    }
  }

  // 추이 응답을 모듈에 넣는다 (그래프·연속 초과 계산용 배열)
  function applyPrediction(module, prediction) {
    const step = prediction.step_minutes ?? TREND_STEP_MINUTES;
    module.seriesSix = toGrid(prediction, 'p1', step);      // 10분 간격, 시각에 맞춘 칸 (대기 = null). 연속 초과 계산·그래프용
    module.seriesDay = toGrid(prediction, 'p2', step);
    module.seriesStepMinutes = step;                         // 칸 간격 (차트가 칸 → 시각 위치를 계산할 때 씀)
    module.hourlySix = toHourly(module.seriesSix, step);    // 1시간 간격 (위험도 변화 카드용)
    module.hourlyDay = toHourly(module.seriesDay, step);
    module.alarmMarkers = prediction.alarms ?? [];
    module.limits = { six: toPercent(prediction.thr_p1), day: toPercent(prediction.thr_p2) };
    module.rawSix = toGrid(prediction, 'p1', step, rawPointValue);   // 같은 칸의 원래 확률 (연속 초과 판정용, 대기 = null)
    module.rawDay = toGrid(prediction, 'p2', step, rawPointValue);
    // 모델 교대 구간별 기준선 (교대 시각에서 기준값이 바뀜). to = null 이면 지금까지 활성
    module.limitSegments = (prediction.threshold_segments ?? []).map(segment => ({
      version: segment.model_version, source: segment.source,
      from: Date.parse(segment.from_ts), to: segment.to_ts ? Date.parse(segment.to_ts) : null,
      six: toPercent(segment.thr_p1), day: toPercent(segment.thr_p2)
    })).filter(segment => Number.isFinite(segment.from));
    const rawP1 = prediction.thr_p1 == null ? NaN : Number(prediction.thr_p1);
    const rawP2 = prediction.thr_p2 == null ? NaN : Number(prediction.thr_p2);
    module.rawLimits = Number.isFinite(rawP1) && Number.isFinite(rawP2) ? { six: rawP1, day: rawP2 } : null;
    module.modelVersion = prediction.model_version ?? null;   // 이 시점 활성 버전 이름 (wafers-core 예측 응답 model_version)
  }

  // 조치 기록 줄: 추이 구간의 경보 + 활성 경보 + 정비 기록
  function buildHistory(module) {
    const rows = (module.alarmMarkers ?? []).map(marker => toAlarmHistory(marker, module));
    if (module.alarm && !rows.some(row => row[4]?.alarmId === module.alarm.id)) {
      rows.push(toAlarmHistory({ alarm_id: module.alarm.id, alarm_tier: module.alarm.tier, fired_ts: module.alarm.firedAt }, module));
    }
    (logCache.get(module.id) ?? []).forEach(log => rows.push(toHistory(log)));
    module.history = rows.filter(row => row[0]);   // 시각 없는 줄은 버림
  }

  // 경보 상세 → 근거 창 요인, 다음 조치 문구
  function applyAlarmDetail(module) {
    const detail = module.alarm ? alarmCache.get(module.alarm.id) : null;
    if (!detail) return;
    const factors = toFactors(detail);
    const horizon = tierInfo(module.alarm.tier).horizon;
    // 근거 창은 3시간·12시간 위험도 칸에만 있다. 고압 규칙 경보(rule)의 요인은 어느 칸에도 넣지 않는다
    if (factors.length && horizon !== 'rule') ctx.demoFactors[module.id] = { [horizon]: factors };
    const top = [...(detail.subsystems ?? [])].sort((a, b) => (b.risk_share_pct ?? 0) - (a.risk_share_pct ?? 0))[0];
    if (top) module.action = `${top.subsystem} · ${top.top_action ?? '점검'}`;
    module.apiSubsystems = detail.subsystems ?? [];   // 부위별 집계 원본 (추후 화면용)
    module.alarm.parentId = detail.alarm?.parent_alarm_id ?? null;   // 상향 경보면 이전(상위) 경보 번호
    module.alarmAdvice = toAdvice(detail);                            // 다음 조치 제안 카드의 점검 내용
  }

  // 경보 상세 → 점검 내용: 위험을 올린 부위 상위 3곳과 권장 조치
  function toAdvice(detail) {
    return [...(detail?.subsystems ?? [])]
      .filter(item => (item.risk_share_pct ?? 0) > 0)
      .sort((a, b) => (b.risk_share_pct ?? 0) - (a.risk_share_pct ?? 0))
      .slice(0, 3)
      .map(item => ({ subsystem: item.subsystem, share: pctText(item.risk_share_pct), action: item.top_action ?? '' }));
  }

  // 연속 초과 횟수: 서버가 직접 주지 않으므로 10분 간격 추이의 마지막 점들로 센다
  // 원래 확률 vs 정확한 임계값으로 비교 (예: 0.08130 은 화면에 8.1% 로 보여도 0.081336 미만이라 초과가 아님)
  function applyConsec(module) {
    if (!module.seriesSix) return;
    const steps = ctx.demo.model.debounceSteps ?? 2;
    const shown = ctx.demo.limits;
    // 기준값: 이 모듈의 서버 원값 → 다른 모듈에서 받은 서버 기준(%) 순. 둘 다 없으면 연속 초과를 세지 않는다 (예시 기준값으로 판정하지 않음)
    const limits = module.rawLimits ?? (Number.isFinite(shown?.six) && Number.isFinite(shown?.day) ? { six: shown.six / 100, day: shown.day / 100 } : null);
    if (!limits) {
      module.alarmState = { ...module.activeState };
      return;
    }
    const six = module.rawSix ?? module.seriesSix.map(value => (Number.isFinite(value) ? value / 100 : null));
    const day = module.rawDay ?? module.seriesDay.map(value => (Number.isFinite(value) ? value / 100 : null));
    module.alarmState = {
      p1Consec: trailingOver(six, limits.six, steps),
      p2Consec: trailingOver(day, limits.day, steps),
      ...module.activeState
    };
  }

  // 모듈 1대의 추이·경보 상세를 현재 시점으로 받는다 (실패해도 나머지 화면은 유지)
  async function fetchModuleDetail(module, warnings) {
    // 대기(idle) 설비도 추이를 받는다: 대기 전까지 쌓인 선은 그대로 보여 주고 대기 구간만 비운다
    try {
      applyPrediction(module, await getJson(`/api/tools/${encodeURIComponent(module.id)}/predictions`, predictionQuery(minutes)));
      module.trendFailed = false;
    } catch (error) {
      warnings.push(`${module.id} 추이: ${error.message}`);
      module.trendFailed = true;   // 추이만 못 받음 → 차트에 '추이 데이터를 불러오지 못했습니다' 안내 (chart.js·show-module.js)
    }
    module.seriesMinutes = minutes;   // 이 시점으로 받았다는 표시 (다시 받지 않게)
    if (module.alarm && !alarmCache.has(module.alarm.id)) {
      try {
        alarmCache.set(module.alarm.id, await getJson(`/api/alarms/${encodeURIComponent(module.alarm.id)}`));
      } catch (error) {
        warnings.push(`${module.id} 경보 상세: ${error.message}`);
      }
    }
  }

  // 받은 모듈 목록을 2안 데이터 객체에 그 자리에서 반영한다 (화면 코드는 같은 객체를 그대로 읽음)
  // 화면 기준값(%): 서버 추이 응답의 thr_p1·thr_p2. 받은 모듈이 하나도 없으면 비워 둔다(null → 화면 '—', '기준값 없음').
  // 예전에는 예시 기준값(8.1%·12.8%)이 그대로 남아 서버 데이터와 섞였다.
  function applyLimits(modules) {
    const limits = modules.find(module => Number.isFinite(module.limits?.six) && Number.isFinite(module.limits?.day))?.limits;
    const changed = limits ? (ctx.demo.limits.six !== limits.six || ctx.demo.limits.day !== limits.day) : Number.isFinite(ctx.demo.limits.six);
    ctx.demo.limits = limits ? { ...limits } : { six: null, day: null };
    return changed;
  }

  function commit(modules, toolsBody) {
    const { demo, demoFactors } = ctx;
    Object.keys(demoFactors).forEach(key => delete demoFactors[key]);   // 예시 요인은 서버 모드에서 쓰지 않음
    applyLimits(modules);
    if (toolsBody.model_version) demo.model.version = toolsBody.model_version;
    // /api/tools 가 준 버전 이름은 따로 둔다 (model-info.js 가 demo.model.version 을 화면 표시값으로 덮어쓰므로). 없으면 null
    demo.model.toolsVersion = toolsBody.model_version ?? null;
    modules.forEach(module => {
      buildHistory(module);
      applyAlarmDetail(module);
      applyConsec(module);
      // 작업지시·결재는 서버 API가 없으므로 예시 작업지시를 서버 데이터에 섞지 않는다 (예시 모드 ?api=off 에서만 표시)
    });
    demo.modules.splice(0, demo.modules.length, ...modules);
    if (!modules.some(module => module.id === demo.defaultModule)) demo.defaultModule = (modules.find(module => module.status === 'priority') ?? modules[0]).id;
    setSnapshotFor(modules.find(module => module.id === (selectedId ?? demo.defaultModule)) ?? modules[0]);
  }

  // 화면 기준 시각 = 고른 모듈의 as_of (재생 시각은 장비마다 다르므로 고른 모듈 기준)
  function setSnapshotFor(module) {
    const asOf = toKst(module?.apiRaw?.as_of) ?? ctx.demo.snapshot;
    const changed = ctx.demo.snapshot !== asOf;
    ctx.demo.snapshot = asOf;
    return changed;
  }

  // /api/tools → 모듈 목록 (정렬, 활성 경보 유지 시각 보관)
  async function fetchModules(m) {
    const toolsBody = await getJson('/api/tools', replayQuery(m));
    const all = Array.isArray(toolsBody?.tools) ? toolsBody.tools : [];
    // 장비 번호가 없는 행(null·빈 값)은 화면에 둘 자리가 없으므로 빼고 알린다. 한 행 때문에 전체가 예시 모드로 떨어지지 않게
    const tools = all.filter(tool => typeof tool?.tool_id === 'string' && tool.tool_id.trim() !== '');
    const skipped = `모듈 번호가 없는 행 ${all.length - tools.length}건은 제외`;
    if (tools.length < all.length && !state.warnings.includes(skipped)) state.warnings.push(skipped);   // 재생할 때마다 같은 경고가 쌓이지 않게
    if (!tools.length) throw Object.assign(new Error(all.length ? '서버 모듈 목록에 모듈 번호가 없음' : '서버 모듈 목록이 비어 있음'), { empty: true, noId: all.length > 0 });
    const modules = tools.map(toModule).sort((a, b) => String(a.id).localeCompare(String(b.id)));
    modules.forEach(module => { module.activeState = module.alarmState; });   // 경보 유지 시각 (연속 초과와 합칠 때 씀)
    return { toolsBody, modules };
  }

  function reportWarnings(warnings, label) {
    if (!warnings.length) {
      if (banner) banner.hidden = true;
      return;
    }
    // 띠에는 사용자용 문장만 (API 경로·주소가 든 원인은 콘솔에만). 장비 번호 없는 행 제외 같은 안내는 그대로 보여 준다
    const shown = warnings.find(text => !/\/|https?:|\.bat/.test(text));
    showBanner('warn', `${label} · 일부 항목 ${warnings.length}건을 불러오지 못했습니다${shown ? ` (${shown}${warnings.length > 1 ? ' 외' : ''})` : ''}`);
    console.warn('[api-adapter] 일부 누락:', warnings);
  }

  // 정비 기록: 재생 시점과 무관하므로 장비마다 한 번만 받는다
  async function fetchLogs(module, warnings) {
    if (logCache.has(module.id)) return;
    try {
      logCache.set(module.id, (await getJson('/api/maintenance-logs', { tool_id: module.id }))?.logs ?? []);
    } catch (error) {
      warnings.push(`${module.id} 정비 기록: ${error.message}`);
    }
  }

  // 처음 보여 줄 모듈: 지난번 기본 모듈 → 우선 점검 → 첫 장비
  const firstModule = (modules, demo) =>
    modules.find(module => module.id === (selectedId ?? demo.defaultModule)) ?? modules.find(module => module.status === 'priority') ?? modules[0];

  // 나머지 장비의 추이·정비 기록·경보 상세를 뒤에서 채운다 (화면은 이미 떠 있음). 4건씩 동시에.
  function fillRest() {
    return enqueue(async () => {
      const warnings = [];
      const rest = ctx.demo.modules.filter(module => module.seriesMinutes !== minutes || !logCache.has(module.id));
      for (let i = 0; i < rest.length; i += 4) {
        await Promise.all(rest.slice(i, i + 4).map(async module => {
          await fetchModuleDetail(module, warnings);
          await fetchLogs(module, warnings);
          buildHistory(module);
          applyAlarmDetail(module);
        }));
      }
      // 처음 모듈에서 기준값을 못 받았으면 뒤에서 받은 모듈의 기준값을 쓰고, 그 기준으로 연속 초과를 다시 센다
      applyLimits(ctx.demo.modules);
      ctx.demo.modules.forEach(applyConsec);
      state.warnings.push(...warnings);
      reportWarnings(state.warnings, '서버 데이터로 표시 중');
      if (rest.length) window.wafersBoard?.refresh();   // 다 받은 뒤 한 번 다시 그림 (고른 모듈·필터는 유지)
    });
  }

  // 처음 열 때: 장비 목록과 처음 보여 줄 모듈 1대만 먼저 받아 화면을 띄우고, 나머지는 뒤에서 받는다
  async function load({ demo, demoFactors }) {
    if (!enabled) {
      setSourceLabel('예시 데이터', '?api=off 로 서버 조회를 껐습니다');
      return state;
    }
    ctx = { demo, demoFactors };
    minutes = 0;   // 시작 시점은 서버 연결을 확인한 뒤 정한다 (아래 savedReplayMinutes)
    setSourceLabel('서버 연결 중', API_BASE, 'pending');   // 연결하는 동안은 경고색 배지를 띄우지 않는다 (서버 모드 전환 시 깜빡임 방지)
    showBanner('loading', '서버 데이터를 불러오는 중…');   // 주소는 띠에 적지 않는다 (배지 title 에 있음)
    try {
      await getJson('/health', {}, HEALTH_TIMEOUT_MS);
      minutes = await savedReplayMinutes();   // 시연 시작 시점(START_AT)에 해당하는 재생 분
      const [{ toolsBody, modules }, summary] = await Promise.all([
        fetchModules(minutes),
        getJson('/api/fleet/summary', replayQuery(minutes)).catch(error => { state.warnings.push(error.message); return null; })
      ]);
      const first = firstModule(modules, demo);
      showBanner('loading', `서버 데이터를 불러오는 중… ${first.id} 먼저 표시합니다`);
      await Promise.all([fetchModuleDetail(first, state.warnings), fetchLogs(first, state.warnings)]);   // 처음 모듈만 먼저
      demo.defaultModule = first.id;
      commit(modules, toolsBody);
      state.mode = 'server';
      state.summary = summary;
      state.replayMaxMinutes = await resolveReplayMax(summary);   // 재생 막대 최대값 (못 받으면 null + 사유)
      setSourceLabel('서버 데이터', `${API_BASE} · ${canWrite ? (localTestApi ? '조회 · 정비 기록 추가(로컬 시험)' : '조회 · 쓰기 허용(팀 내부)') : '조회 전용'}`);
      relabelEvidence();
      reportWarnings(state.warnings, '서버 데이터로 표시 중');
      document.dispatchEvent(new CustomEvent('wafers-api:ready', { detail: { minutes, max: state.replayMaxMinutes } }));   // 재생 막대에 알림
      setTimeout(fillRest, 0);   // 화면을 먼저 그린 뒤 나머지 장비를 받는다
    } catch (error) {
      // 서버를 못 쓰면 예시 데이터 그대로 연다 (demo 는 손대지 않은 상태)
      state.mode = 'fallback';
      state.error = error.message;
      setSourceLabel('예시 데이터', `서버 연결 실패: ${error.message}`);
      // 연결 실패·서버 오류는 getJson 이 일반 Error 로 바꿔 던진다. 그 밖의 TypeError 등은 응답을 화면 값으로 바꾸다 난 오류다
      const convertFailed = error instanceof TypeError || error instanceof RangeError;
      showBanner(error.empty ? 'warn' : 'error', error.empty
        ? `서버에 연결됐지만 ${error.noId ? '모듈 목록에 모듈 번호가 없어' : '모듈 목록이 비어 있어'} 예시 데이터로 표시합니다`
        : error.httpStatus
          ? '서버가 오류로 응답해 예시 데이터로 표시합니다'   // 연결은 됐지만 서버가 오류를 돌려줌
          : convertFailed
            ? '서버 응답을 읽지 못해 예시 데이터로 표시합니다'
            : '서버에 연결하지 못해 예시 데이터로 표시합니다');
      // 자세한 원인(경로·주소·실행 방법)은 띠에 적지 않고 아래 콘솔 경고와 배지 title 에만 남긴다 (2026-12-10)
      console.warn('[api-adapter] 예시 모드로 전환:', error);
      document.dispatchEvent(new CustomEvent('wafers-api:fallback', { detail: { reason: error.message } }));   // 재생 막대가 안내만 표시
    }
    return state;
  }

  // 재생 범위(분): 명세 이름 replayMaxMinutes, 혹시 모를 replay_max_minutes 도 받는다.
  // 마지막 시점 응답에 없으면 replay_minutes=0 으로 한 번 더 물어본다 (GET).
  const readMax = body => {
    const value = Number(body?.replayMaxMinutes ?? body?.replay_max_minutes);
    return Number.isFinite(value) && value > 0 ? value : null;
  };
  async function resolveReplayMax(summary) {
    let max = readMax(summary);
    if (max === null) {
      try {
        max = readMax(await getJson('/api/fleet/summary', { replay_minutes: 0 }));
      } catch (error) {
        console.warn('[api-adapter] 재생 범위 조회 실패:', error);
      }
    }
    state.replayNote = max === null
      ? (summary ? '재생 범위를 서버에서 받지 못함 (fleet/summary 응답에 replayMaxMinutes 없음)' : '재생 범위를 서버에서 받지 못함 (fleet/summary 조회 실패)')
      : null;
    return max;
  }

  // 재생 시점 이동: 설비 목록 1건 + 고른 모듈의 추이 1건(+처음 보는 경보 상세)만 다시 받는다
  function seek(m) {
    if (state.mode !== 'server') return Promise.resolve(false);
    return enqueue(async () => {
      const target = m === null ? null : Math.max(0, Math.round(m));
      try {
        const { toolsBody, modules } = await fetchModules(target);
        minutes = target;
        const warnings = [];
        const chosen = modules.find(module => module.id === (selectedId ?? ctx.demo.defaultModule)) ?? modules[0];
        await fetchModuleDetail(chosen, warnings);
        commit(modules, toolsBody);
        reportWarnings(warnings, '재생 중');
        window.wafersBoard?.refresh();   // 2안 화면 다시 그리기
        document.dispatchEvent(new CustomEvent('wafers-api:seek', { detail: { minutes } }));   // 모델 목록(헤더 버전)도 이 시점으로 다시 받게 알림
        return true;
      } catch (error) {
        showBanner('warn', '재생 시점을 불러오지 못해 이전 화면을 유지합니다');   // 원인은 아래 콘솔 경고에
        console.warn('[api-adapter] 재생 조회 실패:', error);
        return false;
      }
    });
  }

  // 모델 버전 전환(mlops-panel.js) 뒤: 받아 둔 추이는 옛 교대 기록 기준이므로 모두 버리고 현재 시점을 다시 받는다
  async function reloadAfterModelChange() {
    if (state.mode !== 'server') return false;
    ctx.demo.modules.forEach(module => { module.seriesMinutes = undefined; });
    const ok = await seek(minutes);
    if (ok) fillRest();
    return ok;
  }

  // 2안에서 모듈을 고를 때 호출됨: 아직 현재 시점 추이가 없으면 받아서 다시 그린다
  function onSelect(module) {
    if (state.mode !== 'server' || !module) return;
    selectedId = module.id;
    setTimeout(() => refreshFor(module), 0);   // 2안이 모듈을 다 그린 뒤에 처리 (그리는 중에 다시 그리지 않게)
  }

  function refreshFor(module) {
    if (selectedId !== module.id) return;      // 그사이 다른 모듈을 골랐으면 무시
    const needsDetail = module.seriesMinutes !== minutes || (module.alarm && !alarmCache.has(module.alarm.id)) || !logCache.has(module.id);
    if (!needsDetail) {
      if (setSnapshotFor(module)) window.wafersBoard?.refresh();   // 기준 시각만 바뀌면 바로 다시 그림
      return;
    }
    enqueue(async () => {
      const warnings = [];
      await fetchModuleDetail(module, warnings);
      await fetchLogs(module, warnings);   // 아직 안 받은 정비 기록도
      buildHistory(module);
      applyAlarmDetail(module);
      applyConsec(module);
      setSnapshotFor(module);
      if (warnings.length) reportWarnings(warnings, '서버 데이터로 표시 중');
      if (selectedId === module.id) window.wafersBoard?.refresh();
    });
  }

  // ===== 쓰기: 정비 기록 1건 추가 (로컬 시험 API(8100) 또는 배포 화면 같은 출처일 때만, canWrite) =====
  // 지금 화면에는 이 함수를 부르는 곳이 없다 (부르던 다음 조치 카드는 화면에서 뺐다). 자동 저장도 없다.
  async function createMaintenanceLog(body) {
    if (!canWrite || state.mode !== 'server') throw new Error('배포 화면(같은 출처) 또는 로컬 시험 API(127.0.0.1:8100)에서만 저장할 수 있습니다');
    const payload = {
      tool_id: String(body.tool_id),
      alarm_id: body.alarm_id ?? null,
      logged_at: body.logged_at,
      log_type: body.log_type,
      content: body.content,
      author: body.author
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let saved;
    try {
      const response = await fetch(url('/api/maintenance-logs'), {
        method: 'POST', cache: 'no-store', signal: controller.signal,
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!response.ok) {
        let detail = '';
        try { detail = (await response.json())?.detail; } catch { /* 본문 없음 */ }
        throw new Error(`저장 실패 (${response.status})${typeof detail === 'string' && detail ? ` · ${detail}` : ''}`);
      }
      saved = await response.json();
    } catch (error) {
      if (error.name === 'AbortError') throw new Error(`저장 응답 없음 (${REQUEST_TIMEOUT_MS / 1000}초)`);
      if (error instanceof TypeError) throw new Error('서버에 연결하지 못했습니다');
      throw error;
    } finally {
      clearTimeout(timer);
    }
    // 저장한 장비의 정비 기록만 다시 받아 화면에 반영한다
    const module = ctx?.demo.modules.find(item => item.id === payload.tool_id);
    if (module) {
      await enqueue(async () => {
        logCache.delete(module.id);
        const warnings = [];
        await fetchLogs(module, warnings);
        buildHistory(module);
        if (warnings.length) reportWarnings(warnings, '서버 데이터로 표시 중');
      });
      window.wafersBoard?.refresh();
    }
    return saved;
  }

  // 화면에서 쓰는 입구. 변환 함수는 확인·테스트용으로 함께 내보낸다.
  window.wafersApi = {
    API_BASE, enabled, state, load, seek, onSelect, REPLAY_KEY, loadModel, loadReplayState, loginStamp, canWrite, createMaintenanceLog,
    reloadAfterModelChange,
    alarmAdvice: id => toAdvice(alarmCache.get(id)),   // 활성 경보가 아닌 경보의 점검 내용 (받아 둔 경우만)
    get busy() { return pending > 0; },      // 조회 중이면 true (재생 막대가 틱을 건너뜀)
    get minutes() { return minutes; },       // 현재 재생 시점 (null = 마지막 시점)
    transforms: { toPercent, toKst, toModule, toSeries, toGrid, rawPointValue, toHourly, trailingOver, toHistory, toFactors, tierInfo } };
})();
