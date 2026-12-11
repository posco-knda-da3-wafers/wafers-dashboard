// 위험 추이 차트: 그리기, 시각 표시(마커). (표로 보기 코드는 로컬 전용 legacy/removed-cards/table-view 에 보관, 저장소에는 없음)
// 일반 script(전역 범위 공유): 최상위 이름이 다른 파일과 겹치면 안 된다. 로드 순서는 index.html 참고.
'use strict';

function canMarkTime(time) {
  const timestamp = Date.parse(time);
  return !canvas.hidden && timestamp >= from && timestamp <= snapshotAt;
}

function toggleMarker(button, buttons, time, title, alarm) {
  if (marker?.buttons === buttons) {
    clearMarker();
    return;
  }
  clearMarker(false);
  // 고압 규칙 경보(R2·R4)는 확률 경보가 아니므로 '당시 n시간 %' 를 붙이지 않는다 (riskText(null) 이 '—' 를 돌려주므로 따로 막음)
  const issuedRisk = alarm && !isRuleAlarm(alarm) ? riskText(alarm.six) : '';
  marker = { timestamp: Date.parse(time), button, buttons, issuedRisk };
  buttons.forEach(trigger => trigger.setAttribute('aria-pressed', 'true'));
  const note = byId('chart-marker');
  note.textContent = `${dateText(time)} KST · ${title}${issuedRisk ? ` · 당시 ${alarmHorizonText(alarm)} ${issuedRisk}` : ''}`;   // P2 경보면 12시간
  note.hidden = false;
  canvas.setAttribute('aria-describedby', 'chart-period chart-marker');
  drawChart();
  if (chartDialog.open) {
    canvas.scrollIntoView({ block: 'nearest' });
    return;
  }
  canvas.focus({ preventScroll: true });
  byId('trend').scrollIntoView({ block: 'start' });
}

function clearMarker(redraw = true) {
  if (!marker) return;
  marker.buttons.forEach(button => button.setAttribute('aria-pressed', 'false'));
  marker = null;
  const note = byId('chart-marker');
  note.hidden = true;
  note.textContent = '';
  canvas.setAttribute('aria-describedby', 'chart-period');
  if (redraw) drawChart();
}

function getChartTrends(module) {
  // 추이 데이터가 없으면 현재값 표시(끝점)만 그린다. (예전의 상태별 비율 곡선은 로컬 전용 legacy/removed-cards/misc.js, 저장소에는 없음)
  // 서버 모드는 시각에 맞춘 10분 칸(seriesSix·seriesDay, 대기 = null)을 그대로 그려 대기 시작·끝이 정확히 보이게 한다.
  // 예시 데이터에는 10분 칸이 없으므로 1시간 칸(hourlySix·hourlyDay)을 쓴다.
  // slotMinutes: 칸 간격. 마지막 칸 = 기준 시각이고, 칸 i 의 시각은 기준 시각 - (끝까지 남은 칸 수 × 간격).
  // (서버 72칸은 as_of-11h50m 부터라 왼쪽 끝 10분이 비고, 예시 13칸은 정확히 12시간을 채운다)
  const slotMinutes = module.seriesSix ? (module.seriesStepMinutes ?? 10) : 60;
  return [
    {
      horizon: 'day', latest: module.day, values: module.seriesDay ?? module.hourlyDay,
      tone: color('--day'), shape: 'diamond', fill: color('--day-fill'),
      limit: demo.limits.day, limitTone: color('--limit-day'), dash: [2, 5]
    },
    {
      horizon: 'six', latest: module.six, values: module.seriesSix ?? module.hourlySix,
      tone: color('--six'), shape: 'circle', fill: color('--six-fill'),
      limit: demo.limits.six, limitTone: color('--limit-six'), dash: [6, 5]
    }
  ].map(trend => ({
    ...trend,
    // 모델 교대 구간별 기준값 (서버 모드). 구간이 1개뿐이면 기존처럼 한 줄(limit)로 그린다
    limitSegments: (module.limitSegments ?? [])
      .map(segment => ({ from: segment.from, to: segment.to, value: segment[trend.horizon], version: segment.version, source: segment.source }))
      .filter(segment => Number.isFinite(segment.value))
  })).map(trend => {
    const values = trend.values?.slice(-(Math.floor(CHART_HOURS * 60 / slotMinutes) + 1));   // 그래프 구간(최근 CHART_HOURS시간)의 칸만 그린다 (서버 10분 칸 · 예시 1시간 칸)
    const finite = values?.filter(Number.isFinite).length ?? 0;              // 실제 값이 있는 점 수
    return { ...trend, slotMinutes, values: values?.length >= 2 && finite >= 1 ? values : [] };   // 빈 값이 섞여도 버리지 않음
  }).filter(trend => Number.isFinite(trend.latest) || trend.values.length);   // 현재값도 추이도 없으면 뺌
  // → 그래프 구간 전체가 null 이고 현재값도 없을 때만 차트 대신 '예측 데이터 없음' 문구가 나온다 (show-module.js)
}

// 설비 대기 구간: 값이 한 번이라도 들어온 뒤, 그리는 선 모두가 빈 칸(null)인 연속 구간.
// [{ start, end, open }] (칸 번호, open = 지금까지 대기 중). 데이터가 오기 전의 앞쪽 빈 칸은 대기로 보지 않는다.
function standbyRuns(valueLists) {
  if (!valueLists.length) return [];
  const length = valueLists[0].length;
  if (length < 2 || valueLists.some(values => values.length !== length)) return [];   // 칸 수가 다르면 시각을 맞출 수 없음
  const runs = [];
  let seenData = false;
  let run = null;
  for (let index = 0; index < length; index += 1) {
    const empty = valueLists.every(values => !Number.isFinite(values[index]));
    if (!empty) {
      seenData = true;
      if (run) runs.push(run);
      run = null;
    } else if (seenData) {
      if (run) run.end = index;
      else run = { start: index, end: index };
    }
  }
  if (run) runs.push({ ...run, open: true });   // 마지막 칸까지 비어 있음 = 지금 대기 중
  return runs;
}

// 세로축 상한(%) 고르기: 그릴 값과 기준선 최댓값 × 1.2 이상인 가장 작은 '보기 좋은' 값
function chartTop(trends) {
  const values = trends.flatMap(trend => [...(trend.values ?? []), trend.latest, trend.limit, ...trend.limitSegments.map(segment => segment.value)])
    .filter(Number.isFinite);
  const peak = values.length ? Math.max(...values) : 100;
  return [10, 20, 30, 40, 60, 80, 100].find(top => top >= peak * 1.2) ?? 100;
}
// 세로축 눈금: 상한에 맞춰 4~5칸 (예: 30% → 0·10·20·30, 40% → 0·10·20·30·40)
function chartTicks(top) {
  const step = top <= 10 ? 2.5 : top <= 40 ? 10 : 20;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, index) => index * step);
}

function drawChart() {
  if (canvas.hidden) return;
  const { width, height } = canvas.getBoundingClientRect();
  const context = canvas.getContext('2d');
  if (!context || !width || !height) return;

  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  const plot = { left: 44, top: 13, right: width - 10, bottom: height - 25 };
  const xAt = fraction => plot.left + fraction * (plot.right - plot.left);
  // 세로축 상한: 위험도 선·현재값·경보 기준선 중 가장 큰 값에 여유를 둔 보기 좋은 값 (10·20·30·40·60·80·100%).
  // 예전엔 0~100% 고정이라 8~25%에서 움직이는 선이 바닥에 붙었다. 기준선은 항상 축 안에 들어온다 (2026-12-10)
  const trends = getChartTrends(selected);
  const yMax = chartTop(trends);
  const yAt = value => plot.bottom - Math.min(Math.max(value, 0), yMax) * (plot.bottom - plot.top) / yMax;
  const grid = color('--grid');
  const axisText = color('--muted');
  context.textBaseline = 'middle';
  context.font = `12px ${color('--mono')}`;

  function line(x1, y1, x2, y2, tone, weight = 1, dash = []) {
    context.strokeStyle = tone;
    context.lineWidth = weight;
    context.setLineDash(dash);
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.stroke();
    context.setLineDash([]);
  }

  context.textAlign = 'right';
  context.fillStyle = axisText;
  chartTicks(yMax).forEach(value => {
    const y = yAt(value);
    line(plot.left, y, plot.right, y, grid);
    context.fillText(`${value}%`, plot.left - 8, y);
  });

  const tickEvery = width < 320 ? CHART_HOURS / 2 : width < 550 ? CHART_HOURS / 3 : CHART_HOURS / 6;   // 12시간 → 6·4·2시간 간격
  const ticks = Array.from({ length: Math.round(CHART_HOURS / tickEvery) + 1 }, (_, index) => index * tickEvery);
  ticks.forEach(step => {
    const x = xAt(step / CHART_HOURS);
    line(x, plot.top, x, plot.bottom, grid);
    context.textAlign = step === 0 ? 'left' : step === CHART_HOURS ? 'right' : 'center';
    const time = from + step * hourMs;
    const label = step === 0 || step === CHART_HOURS ? `${kstDay.format(time)} ${kstTime.format(time)}` : kstTime.format(time);
    context.fillText(label, x, height - 8);
  });

  const trendsWithHistory = trends.filter(({ values }) => values.length);

  // 칸 번호 → 시각·x 위치. 마지막 칸이 기준 시각(오른쪽 끝)이고 칸 간격(slotMinutes)만큼 왼쪽으로 간다.
  const slotCount = trendsWithHistory[0]?.values.length ?? 0;
  const slotMs = (trendsWithHistory[0]?.slotMinutes ?? 60) * 60000;
  const slotTime = index => snapshotAt - (slotCount - 1 - index) * slotMs;
  const slotX = index => xAt(Math.min(1, Math.max(0, (slotTime(index) - from) / (snapshotAt - from))));

  // 빈 값(null)을 경계로 선을 나눈 구간들: [[x, y], ...] 의 배열
  function segments(values) {
    const parts = [];
    let current = [];
    values.forEach((value, index) => {
      if (!Number.isFinite(value)) {                   // 빈 값 → 지금 구간을 닫음
        if (current.length) parts.push(current);
        current = [];
        return;
      }
      current.push([slotX(index), yAt(value)]);
    });
    if (current.length) parts.push(current);
    return parts;
  }

  function path(values) {
    context.beginPath();
    segments(values).forEach(points => {
      context.moveTo(...points[0]);
      points.slice(1).forEach(point => context.lineTo(...point));
      if (points.length === 1) context.lineTo(points[0][0] + .01, points[0][1]);   // 외따로 떨어진 한 점도 보이게
    });
  }

  function shade(values, topColor) {
    const gradient = context.createLinearGradient(0, plot.top, 0, plot.bottom);
    gradient.addColorStop(0, topColor);
    gradient.addColorStop(1, 'transparent');
    context.fillStyle = gradient;
    segments(values).filter(points => points.length > 1).forEach(points => {   // 구간마다 아래를 채움
      context.beginPath();
      context.moveTo(...points[0]);
      points.slice(1).forEach(point => context.lineTo(...point));
      context.lineTo(points.at(-1)[0], plot.bottom);
      context.lineTo(points[0][0], plot.bottom);
      context.closePath();
      context.fill();
    });
  }

  function series(values, tone) {
    path(values);
    context.strokeStyle = tone;
    context.lineWidth = 2.5;
    context.lineJoin = 'round';
    context.lineCap = 'round';
    context.stroke();
  }

  function endMarker(value, tone, shape) {
    const x = plot.right;
    const y = yAt(value);
    context.beginPath();
    if (shape === 'diamond') {
      const radius = 6;
      context.moveTo(x, y - radius);
      context.lineTo(x + radius, y);
      context.lineTo(x, y + radius);
      context.lineTo(x - radius, y);
      context.closePath();
    } else {
      context.arc(x, y, 4.5, 0, 2 * Math.PI);
    }
    context.fillStyle = color('--plot');
    context.fill();
    context.strokeStyle = tone;
    context.lineWidth = 2;
    context.stroke();
  }

  // 설비 대기 구간: 옅은 바탕 + 양쪽 점선 + '대기 중' 문구. 선은 대기 앞에서 끝나고 재개 지점부터 새로 시작한다(segments).
  const runs = standbyRuns(trendsWithHistory.map(({ values }) => values));
  byId('limit-standby').hidden = !runs.length;   // 범례 '대기'는 대기 구간이 있을 때만

  function standbyBand({ start, end, open }) {
    const x1 = slotX(start - .5);                  // 마지막 값과 첫 빈 칸 사이부터
    const x2 = open ? plot.right : slotX(end + .5);
    // CSS 변수가 없으면(예전 CSS 가 캐시에 남은 경우) 빈 값이 되어 앞 채움색(진한 글자색)으로 칠해진다 → 옅은 기본색으로 대신한다
    context.fillStyle = color('--standby-fill') || 'rgba(140, 145, 130, .1)';
    context.fillRect(x1, plot.top, x2 - x1, plot.bottom - plot.top);
    const edge = color('--standby-line') || 'rgba(140, 145, 130, .45)';
    line(x1, plot.top, x1, plot.bottom, edge, 1, [3, 3]);
    if (!open) line(x2, plot.top, x2, plot.bottom, edge, 1, [3, 3]);
  }

  // 대기 구간 문구 (선을 그린 뒤 맨 위에 얹는다)
  // 실제 서버는 짧은 대기가 잦게 끊겨 오므로, 문구 폭보다 좁은 닫힌 구간이나 앞 문구와 겹치는 문구는 생략한다
  // (옅은 바탕·점선과 범례 '대기'로 구간은 계속 보인다). 지금 대기 중인 열린 구간 문구는 늘 그린다.
  function standbyLabels() {
    // 구간마다 문구 상자 계산: 구간 가운데에 두되 그래프 밖으로 나가면 안쪽으로 밀어 넣는다
    const boxes = runs.map(({ start, end, open }) => {
      const x1 = slotX(start - .5);
      const x2 = open ? plot.right : slotX(end + .5);
      const title = open ? '대기 중' : '대기';   // 용어 정리 10: 설비 대기 → 대기
      const period = open ? `${kstTime.format(slotTime(start))}~` : `${kstTime.format(slotTime(start))}~${kstTime.format(slotTime(end))}`;
      const width = Math.max(context.measureText(title).width, context.measureText(period).width) + 10;
      const center = Math.max(plot.left + width / 2, Math.min((x1 + x2) / 2, plot.right - width / 2));
      return { open, lines: [title, period], width, center, left: center - width / 2, right: center + width / 2, fits: x2 - x1 >= width };
    });
    const kept = boxes.filter(box => box.open);   // 열린 구간을 먼저 자리 잡게 한다
    boxes.filter(box => !box.open && box.fits).forEach(box => {
      if (kept.every(other => box.right + 4 <= other.left || box.left >= other.right + 4)) kept.push(box);
    });
    // 바탕을 깔아 선·눈금 위에서도 읽히게 한다
    kept.forEach(box => label(box.lines, box.center, plot.top + 3, box.width, 'center'));
    // 지금 시점에는 값이 없음: 선이 지나는 아래쪽 대신 '대기 중' 문구 바로 아래(위쪽)에 둔다 (위험도 선과 겹치지 않게)
    if (runs.some(run => run.open)) label([`${kstTime.format(snapshotAt)} 현재 · 값 없음`], plot.right - 4, plot.top + 3 + 2 * 16 + 6, null, 'right');
  }

  // 옅은 바탕 위 회색 글자 여러 줄 (align: center = x 가 가운데, right = x 가 오른쪽 끝)
  function label(lines, x, top, width, align) {
    const boxWidth = width ?? Math.max(...lines.map(text => context.measureText(text).width)) + 10;
    const left = align === 'right' ? x - boxWidth : x - boxWidth / 2;
    context.fillStyle = color('--plot');
    context.globalAlpha = .82;
    context.fillRect(left, top, boxWidth, lines.length * 16 + 2);
    context.globalAlpha = 1;
    context.fillStyle = color('--muted');
    context.textAlign = 'center';
    lines.forEach((text, index) => context.fillText(text, left + boxWidth / 2, top + 9 + index * 16));
  }

  // 대기 직전 마지막 점과 재개 첫 점에 속이 빈 동그라미 (선이 끊긴 자리를 분명히)
  function gapEnds(values, tone) {
    const ends = [];
    runs.forEach(({ start, end, open }) => {
      if (Number.isFinite(values[start - 1])) ends.push(start - 1);
      if (!open && Number.isFinite(values[end + 1])) ends.push(end + 1);
    });
    ends.forEach(index => {
      context.beginPath();
      context.arc(slotX(index), yAt(values[index]), 3.5, 0, 2 * Math.PI);
      context.fillStyle = color('--plot');
      context.fill();
      context.strokeStyle = tone;
      context.lineWidth = 2;
      context.stroke();
    });
  }

  runs.forEach(standbyBand);
  trendsWithHistory.forEach(({ values, fill }) => shade(values, fill));
  // 기준선: 그래프 구간 안에서 모델이 바뀌었으면 교대 구간마다 그 버전의 기준값으로 끊어 그린다 (계단식)
  const timeX = time => xAt(Math.min(1, Math.max(0, (time - from) / (snapshotAt - from))));
  const visibleSegments = segments => segments.filter(segment => (segment.to ?? Infinity) > from && segment.from <= snapshotAt);
  trends.forEach(({ limit, limitTone, dash, limitSegments }) => {
    const shown = visibleSegments(limitSegments);
    if (shown.length >= 2) {
      shown.forEach(segment => {
        const x1 = timeX(Math.max(segment.from, from));
        const x2 = timeX(Math.min(segment.to ?? snapshotAt, snapshotAt));
        if (x2 > x1) line(x1, yAt(segment.value), x2, yAt(segment.value), limitTone, 1.3, dash);
      });
    } else if (Number.isFinite(limit)) {
      line(plot.left, yAt(limit), plot.right, yAt(limit), limitTone, 1.3, dash);   // 서버가 기준값을 안 주면 기준선을 그리지 않음
    }
  });
  // 모델 교대 지점: 세로 점선 + 아래쪽 작은 라벨 (파이프라인 교대면 'v1.1 전환', 대시보드에서 바꾼 교대면 'v1.1 수동 전환')
  const switches = visibleSegments(trends[0]?.limitSegments ?? []).filter((segment, index, list) => index > 0 && segment.from > from && segment.version !== list[index - 1].version);
  switches.forEach(segment => {
    const x = timeX(segment.from);
    line(x, plot.top, x, plot.bottom, color('--muted'), 1, [2, 3]);
    const text = `${segment.version} ${segment.source === 'manual' ? '수동 전환' : '전환'}`;
    const boxWidth = context.measureText(text).width + 10;
    label([text], Math.min(plot.right - boxWidth / 2, Math.max(plot.left + boxWidth / 2, x)), plot.bottom - 20, boxWidth, 'center');
  });
  trendsWithHistory.forEach(({ values, tone }) => series(values, tone));
  trendsWithHistory.forEach(({ values, tone }) => gapEnds(values, tone));
  standbyLabels();
  trends.filter(({ latest }) => Number.isFinite(latest)).forEach(({ latest, tone, shape }) => endMarker(latest, tone, shape));   // 현재값이 있을 때만 끝점
  // 추이 API 만 실패해 선이 하나도 없으면, 빈 격자 가운데에 대기 구간 문구와 같은 옅은 바탕 회색 글자로 안내한다
  // (대기 구간 빈칸은 추이를 받은 경우라 여기에 해당하지 않는다)
  if (selected?.trendFailed && !trendsWithHistory.length) {
    label(['추이 데이터를 불러오지 못했습니다', '현재값만 표시'], (plot.left + plot.right) / 2, (plot.top + plot.bottom) / 2 - 17, null, 'center');
  }

  if (marker) {
    const x = xAt((marker.timestamp - from) / (snapshotAt - from));
    const clock = kstTime.format(marker.timestamp);
    const text = marker.issuedRisk ? `${clock} · ${marker.issuedRisk}` : clock;
    const badgeWidth = context.measureText(text).width + 12;
    const left = Math.max(plot.left, Math.min(x - badgeWidth / 2, plot.right - badgeWidth));
    line(x, plot.top, x, plot.bottom, color('--text'), 1, [4, 4]);
    context.fillStyle = color('--text');
    context.fillRect(left, plot.top, badgeWidth, 17);
    context.fillStyle = color('--plot');
    context.textAlign = 'center';
    context.fillText(text, left + badgeWidth / 2, plot.top + 9);
  }
}
