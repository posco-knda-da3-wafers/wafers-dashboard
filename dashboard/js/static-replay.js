/*
 * GitHub Pages 정적 체험판용 48시간 실측 재생 어댑터 (기본은 *.github.io 에서만 켜짐. ?demo=replay 를 붙이면 어느 주소에서든 켜짐)
 * -----------------------------------------------------------------------------------------
 * - 활성화 조건: *.github.io 호스트(별도 ?api_base= 및 ?api=fixed 없을 때) 또는 명시적 ?demo=replay
 * - EC2 실서버(http://3.38.6.8), 로컬 중계(:8001), 로컬 API(:8100), CI(:8080)에서는 주소에 ?demo=replay 가 없으면 즉시 종료해 영향 0.
 *   ?demo=replay 를 붙이면 그 주소에서도 체험판이 켜져 /health · /api/* 를 메모리 데이터로 대신 응답한다 (?api_base= 를 함께 주면 꺼짐)
 * - 활성화 시 dashboard/assets/demo-replay.json (cooling_3h12h_v1.0 실제 평가 구간 48시간 스냅샷)을 읽어
 *   동일 출처 GET /health · /api/* 요청만 메모리에서 응답하므로 api-adapter.js·replay-bar.js·model-info.js 를
 *   수정하지 않고도 재생/정지/배속/슬라이더·추이·SHAP 근거·절면도가 서버 없이 그대로 동작합니다.
 */
(() => {
  'use strict';

  const params = new URLSearchParams(location.search);
  const isGitHubPages = location.hostname.endsWith('.github.io');
  const explicitReplay = params.get('demo') === 'replay';
  const hasCustomApi = Boolean(params.get('api_base'));
  const active = !hasCustomApi && ((isGitHubPages && params.get('api') !== 'fixed') || explicitReplay);
  if (!active) return;

  // 기존 QR 코드나 북마크가 ?api=off 로 들어와도 GitHub Pages에서는 정적 재생 모드로 바로 열리게 정리
  if (isGitHubPages && params.get('api') === 'off') {
    params.delete('api');
    const nextSearch = params.toString();
    const nextUrl = location.pathname + (nextSearch ? `?${nextSearch}` : '') + location.hash;
    try { history.replaceState(null, '', nextUrl); } catch { /* replaceState 불가 환경 무시 */ }
  }

  const nativeFetch = window.fetch.bind(window);
  const DATA_URL = new URL('./assets/demo-replay.json?v=20261210a', location.href).toString();
  const P1_TIERS = new Set(['P1_new', 'P1_escalation']);
  const RULE_TIERS = new Set(['PRESSURE_HIGH_R2', 'PRESSURE_HIGH_R4']);
  const DOMAIN_TO_FAULT = { cooling_loss: 'cooling_loss', pressure_high_rule: 'pressure_high' };

  let dataPromise = null;
  function loadData() {
    if (!dataPromise) {
      dataPromise = nativeFetch(DATA_URL, { cache: 'default' }).then(res => {
        if (!res.ok) throw new Error(`demo-replay.json 로드 실패 (${res.status})`);
        return res.json();
      });
    }
    return dataPromise;
  }

  function toIsoKst(ms) {
    return new Date(ms + 9 * 3600000).toISOString().slice(0, 19) + '+09:00';
  }

  function parseReplayMinutes(urlObj, maxMin) {
    const raw = urlObj.searchParams.get('replay_minutes');
    if (raw === null || raw === '') return maxMin;
    const n = Number(raw);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(maxMin, Math.floor(n)));
  }

  function tierRank(tier) {
    if (P1_TIERS.has(tier)) return 0;
    if (tier === 'P2_new') return 1;
    return 2;
  }

  function findLatestPoint(pts, m) {
    if (!pts || !pts.length) return null;
    let lo = 0;
    let hi = pts.length - 1;
    let best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (pts[mid][0] <= m) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return best >= 0 ? pts[best] : null;
  }

  function buildToolState(data, tid, m) {
    const meta = data.meta;
    const asOfMs = meta.start_ms + m * 60000;
    const pts = data.points[tid] || [];
    const alarms = data.alarms[tid] || [];
    const pt = findLatestPoint(pts, m);

    const hasPoint = Boolean(pt);
    // fleet_state.py classify() 와 동일: predictions 행의 is_fresh 만으로 대기 여부 판정
    const isFresh = Boolean(pt && pt[3] === 1);
    const r2 = Boolean(pt && pt[4] === 1);
    const r4 = Boolean(pt && pt[5] === 1);
    const p1 = hasPoint ? pt[1] : null;
    const p2 = hasPoint ? pt[2] : null;

    // 활성 경보 선택: fired_min <= m < until_min, 등급(P1 → P2 → 규칙) 우선, 최신 발령 순
    let activeAlarm = null;
    let alarms24h = 0;
    for (let i = 0; i < alarms.length; i += 1) {
      const a = alarms[i];
      if (a.fired_min > m - 1440 && a.fired_min <= m) alarms24h += 1;
      if (a.fired_min <= m && a.until_min > m) {
        if (
          !activeAlarm
          || tierRank(a.tier) < tierRank(activeAlarm.tier)
          || (tierRank(a.tier) === tierRank(activeAlarm.tier) && a.fired_min > activeAlarm.fired_min)
        ) {
          activeAlarm = a;
        }
      }
    }

    let status = 'normal';
    if (!isFresh) status = 'hold';
    else if (activeAlarm && P1_TIERS.has(activeAlarm.tier)) status = 'priority';
    else if ((activeAlarm && (activeAlarm.tier === 'P2_new' || RULE_TIERS.has(activeAlarm.tier))) || r2 || r4) status = 'watch';

    const hidden = status === 'hold';
    const fault = (status === 'priority' || status === 'watch')
      ? (DOMAIN_TO_FAULT[activeAlarm?.domain] || 'pressure_high')
      : null;
    const score = hidden ? null : (status === 'priority' ? p1 : p2);

    return {
      tool_id: tid,
      as_of: toIsoKst(asOfMs),
      model_version: meta.model_version,
      checkpoint_ts: hasPoint ? toIsoKst(meta.start_ms + pt[0] * 60000) : null,
      status,
      fault,
      p1_prob: hidden ? null : p1,
      p2_prob: hidden ? null : p2,
      score,
      is_fresh: isFresh,
      window_age_minutes: hasPoint ? Math.max(0, m - pt[0]) : null,
      r2_triggered: r2,
      r4_triggered: r4,
      alarms_24h: alarms24h,
      active_alarm: activeAlarm ? {
        alarm_id: activeAlarm.id,
        alarm_tier: activeAlarm.tier,
        alarm_prob: activeAlarm.prob,
        fired_ts: toIsoKst(meta.start_ms + activeAlarm.fired_min * 60000),
        active_until: toIsoKst(meta.start_ms + activeAlarm.until_min * 60000)
      } : null
    };
  }

  function jsonResponse(body, status = 200) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  async function handleApi(urlObj, method) {
    const path = urlObj.pathname;
    if (method !== 'GET') {
      return jsonResponse({ detail: '정적 체험판에서는 읽기 전용입니다.' }, 403);
    }
    if (path === '/health') return jsonResponse({ status: 'good', mode: 'static-demo' });

    const data = await loadData();
    const meta = data.meta;
    const m = parseReplayMinutes(urlObj, meta.replay_max_minutes);

    if (path === '/api/fleet/summary') {
      const states = meta.tools.map(tid => buildToolState(data, tid, m));
      const counts = { normal: 0, watch: 0, priority: 0, hold: 0 };
      let activeAlarms = 0;
      let alarmsLast24h = 0;
      states.forEach(s => {
        counts[s.status] = (counts[s.status] || 0) + 1;
        if (s.active_alarm) activeAlarms += 1;
        alarmsLast24h += s.alarms_24h;
      });
      return jsonResponse({
        replay_minutes: urlObj.searchParams.has('replay_minutes') ? m : null,
        replay_max_minutes: meta.replay_max_minutes,
        tool_count: states.length,
        total: states.length,
        monitored: states.length - counts.hold,
        counts,
        activeAlarms,
        alarmsLast24h
      });
    }

    if (path === '/api/tools') {
      return jsonResponse({
        model_version: meta.model_version,
        tools: meta.tools.map(tid => buildToolState(data, tid, m))
      });
    }

    const predMatch = /^\/api\/tools\/([^/]+)\/predictions$/.exec(path);
    if (predMatch) {
      const tid = decodeURIComponent(predMatch[1]);
      const hours = Number(urlObj.searchParams.get('hours')) || 12;
      const fromMin = m - hours * 60;
      const pts = (data.points[tid] || [])
        .filter(pt => pt[0] > fromMin && pt[0] <= m)
        .map(pt => ({
          ts: toIsoKst(meta.start_ms + pt[0] * 60000),
          p1: pt[1],
          p2: pt[2],
          fresh: pt[3] === 1,
          r2: pt[4] === 1,
          r4: pt[5] === 1,
          model_version: meta.model_version
        }));
      const alarms = (data.alarms[tid] || [])
        .filter(a => a.fired_min > fromMin && a.fired_min <= m)
        .map(a => ({
          alarm_id: a.id,
          alarm_tier: a.tier,
          alarm_prob: a.prob,
          fired_ts: toIsoKst(meta.start_ms + a.fired_min * 60000),
          active_until: toIsoKst(meta.start_ms + a.until_min * 60000)
        }));
      return jsonResponse({
        tool_id: tid,
        as_of: toIsoKst(meta.start_ms + m * 60000),
        hours,
        step_minutes: meta.step_minutes,
        model_version: meta.model_version,
        thr_p1: meta.thr_p1,
        thr_p2: meta.thr_p2,
        threshold_segments: [{
          model_version: meta.model_version,
          source: 'pipeline',
          from_sec: 0,
          to_sec: null,
          from_ts: meta.start_iso,
          to_ts: null,
          thr_p1: meta.thr_p1,
          thr_p2: meta.thr_p2
        }],
        points: pts,
        alarms
      });
    }

    const alarmMatch = /^\/api\/alarms\/([^/]+)$/.exec(path);
    if (alarmMatch) {
      const aid = decodeURIComponent(alarmMatch[1]);
      const det = data.alarm_details[aid];
      return det ? jsonResponse(det) : jsonResponse({ detail: 'not found' }, 404);
    }

    if (path === '/api/maintenance-logs') {
      return jsonResponse({ logs: [] });
    }

    if (path === '/api/models/active') {
      return jsonResponse({
        model_version: meta.model_version,
        display_name: 'cooling_early_warning (3h·12h)',
        debounce_steps: 2,
        cooldown_hours: 12,
        is_active: true
      });
    }

    if (/^\/api\/models\/[^/]+\/metrics$/.test(path)) {
      return jsonResponse({ metrics: [] });
    }

    if (path === '/api/v1/models') {
      return jsonResponse(data.models);
    }

    return null;
  }

  window.fetch = function staticReplayFetch(input, init) {
    try {
      const rawUrl = typeof input === 'string' ? input : input?.url;
      if (rawUrl) {
        const parsed = new URL(rawUrl, location.href);
        const targetOrigin = parsed.origin === location.origin || (explicitReplay && parsed.origin === 'http://127.0.0.1:8001');
        if (targetOrigin && (parsed.pathname === '/health' || parsed.pathname.startsWith('/api/'))) {
          const method = String(init?.method || (typeof input !== 'string' && input?.method) || 'GET').toUpperCase();
          return handleApi(parsed, method).then(res => res || nativeFetch(input, init));
        }
      }
    } catch { /* fallback to nativeFetch */ }
    return nativeFetch(input, init);
  };

  // 헤더 출처 배지를 정직하게 '체험판 (실측 재생)'으로 표기 (서버 데이터로 오인 방지)
  function relabelBadge() {
    const badge = document.querySelector('.header-status-source');
    if (!badge) return;
    badge.textContent = '체험판 (실측 재생)';
    badge.dataset.source = 'server';
    badge.title = 'GitHub Pages 정적 체험판 · cooling_3h12h_v1.0 평가 구간 48시간 재생 (별도 서버 불필요)';
  }
  document.addEventListener('wafers-api:ready', () => {
    relabelBadge();
    setTimeout(relabelBadge, 150);
  });
})();
