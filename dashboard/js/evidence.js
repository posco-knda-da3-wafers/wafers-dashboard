// 근거 보기 패널 열기 (절면도는 evidence-cutaway.js 의 evidenceOverlay).
// 일반 script(전역 범위 공유): 최상위 이름이 다른 파일과 겹치면 안 된다. 로드 순서는 index.html 참고.
// 요약 방식 (최종 회의 C안): 부위별 위험 비중 막대 1줄 + 권장 조치 1줄, 위험 높임 상위 4개·낮춤 상위 2개, 전체 요인은 접기.
// 모델 설명·발령 조건은 모델 정보 창에서 보므로 여기서는 뺐다.
'use strict';

const EVIDENCE_TOP_UP = 4;          // 위험을 높인 요인: 기본으로 보여 줄 개수
const EVIDENCE_TOP_DOWN = 2;        // 위험을 낮춘 요인: 기본으로 보여 줄 개수
const EVIDENCE_LEGEND_MIN = 1;      // 부위 범례에 이름을 적는 최소 비중(%). 이보다 작으면 막대에만 남는다
const EVIDENCE_BAR_MAX = 30;        // 요인 막대 100% 너비에 해당하는 기여 비중(%)

// 요인 값을 읽기 쉬운 단위로: 경과시간 → 시간·일, 횟수 → 회, 로그 변환 값은 숨김
function evidenceValueText(name, value) {
  const number = Number(value);
  if (value === null || value === undefined || !Number.isFinite(number)) return '';
  if (name.includes('로그')) return '';
  // 이름에 '시간'이 들어간 요인(경과시간·식각시간·연속 가동 시간 등)은 시간 단위로 읽는다
  if (/경과시간|식각시간|시간$/.test(name)) return number >= 48 ? `${Math.round(number / 24)}일` : `${Number(number.toFixed(1))}시간`;
  if (name.includes('횟수')) return `${Math.round(number)}회`;
  // 단위를 모르는 값은 숫자만 덩그러니 두지 않고 '입력값'이라고 밝힌다 (뜻은 마우스 설명에 · 2026-12-10)
  return `입력값 ${Number(number.toFixed(2))}`;
}

// 요인 한 줄: ▲/▼ · 이름(+값) · 기여 막대 · 비중. 비중이 없는 예시 요인은 막대 없이 이름만
function evidenceRow([direction, name, detail, , meta]) {
  const up = direction === 'up';
  const row = element('li', 'evidence-row');
  row.dataset.effect = up ? 'up' : 'down';
  row.title = detail ?? '';                                  // 원래 설명 문장은 마우스를 올리면 보인다
  const arrow = element('span', 'effect-arrow', up ? '▲' : '▼');
  arrow.setAttribute('aria-hidden', 'true');
  const label = element('span', 'evidence-row-name', name);
  const valueText = evidenceValueText(name, meta?.value);
  if (valueText) {
    const small = element('small', null, valueText);
    if (valueText.startsWith('입력값')) small.title = '모델에 들어간 이 요인의 값 (원래 단위)';
    label.append(small);
  }
  const hidden = element('span', 'sr-only', up ? '위험 증가' : '위험 감소');
  row.append(arrow, hidden, label);
  if (Number.isFinite(meta?.share)) {
    const bar = element('span', 'evidence-bar');
    bar.setAttribute('aria-hidden', 'true');
    const fill = element('i');
    fill.style.width = `${Math.min(100, meta.share / EVIDENCE_BAR_MAX * 100)}%`;
    bar.append(fill);
    row.append(bar, element('span', 'evidence-share', riskText(meta.share)));
  }
  return row;
}

// 부위별 위험 비중 막대 + 범례 + 1위 부위 권장 조치 (서버 경보 상세에만 있음)
function renderEvidenceParts(parts) {
  const section = byId('evidence-parts');
  section.hidden = !parts.length;
  if (!parts.length) return;
  const sorted = [...parts].sort((a, b) => b.share - a.share);
  const stack = byId('evidence-stack');
  stack.replaceChildren(...sorted.map((part, index) => {
    const piece = element('i');
    piece.dataset.slot = String(index);
    piece.style.width = `${Math.max(0, part.share)}%`;
    piece.title = `${part.name} ${riskText(part.share)}`;
    return piece;
  }));
  stack.setAttribute('aria-label', sorted.map(part => `${part.name} ${riskText(part.share)}`).join(', '));
  const shown = sorted.filter(part => part.share >= EVIDENCE_LEGEND_MIN);
  const rest = sorted.length - shown.length;
  byId('evidence-legend').replaceChildren(
    ...shown.map((part, index) => {
      const item = element('li', null, `${part.name} `);
      item.dataset.slot = String(index);
      item.append(element('b', null, riskText(part.share)));
      return item;
    }),
    ...(rest ? [element('li', 'evidence-legend-rest', `그 외 ${rest}곳 ${EVIDENCE_LEGEND_MIN}% 미만`)] : [])
  );
  const top = sorted[0];
  byId('evidence-action').textContent = top.action ? `권장 조치 · ${top.action}` : '';
  byId('evidence-action').hidden = !top.action;
}

function openEvidence(horizon, trigger) {
  const value = selected?.[horizon];
  if (!Number.isFinite(value) || evidenceDrawer.open) return;

  const period = horizonLabels[horizon];
  const predictionContext = `${selected.id} · ${period}`;
  byId('evidence-context').textContent = predictionContext;
  byId('evidence-value').className = `evidence-value series-${horizon}`;
  setReading('evidence-value', value);
  byId('evidence-threshold').textContent = riskText(demo.limits[horizon]);
  byId('evidence-time').textContent = `${dateText(demo.snapshot)} KST`;

  const { own: ownFactors, factors } = factorsFor(selected, horizon);
  const note = byId('evidence-example-note');
  const serverMode = isServerMode();
  note.textContent = serverMode
    ? (factors.length ? '경보 상세 기준 부위별 비중과 요인입니다.' : '서버는 경보가 발령된 시점에만 기여 요인을 줍니다. 지금 이 모듈은 경보가 없어 표시할 요인이 없습니다.')
    : ownFactors ? '요인과 방향은 화면 확인용 예시입니다.'
    : factors.length ? '정상 모듈에 공통으로 적용한 예시 설명입니다.'
    : '이 예측 구간에 등록된 예시 요인이 없습니다.';

  // 서버 데이터: 부위(kind 'part')는 막대로, 나머지는 요인 목록으로. 예시 데이터는 전부 요인 목록
  const parts = factors.filter(factor => factor[4]?.kind === 'part').map(factor => factor[4]);
  const causes = factors.filter(factor => factor[4]?.kind !== 'part');
  renderEvidenceParts(parts);

  const ups = causes.filter(([direction]) => direction === 'up');
  const downs = causes.filter(([direction]) => direction !== 'up');
  const topUp = ups.slice(0, EVIDENCE_TOP_UP);
  const topDown = downs.slice(0, EVIDENCE_TOP_DOWN);
  const fillGroup = (key, list, total, label) => {
    const title = byId(`evidence-${key}-title`);
    title.hidden = !list.length;
    title.textContent = total > list.length ? `${label} 상위 ${list.length} / ${total}` : label;
    byId(`evidence-${key}`).replaceChildren(...list.map(evidenceRow));
  };
  fillGroup('up', topUp, ups.length, '▲ 위험을 높인 요인');
  fillGroup('down', topDown, downs.length, '▼ 위험을 낮춘 요인');

  // 기본 목록에 다 들어가면 전체 보기는 숨긴다
  const all = byId('evidence-all');
  all.open = false;
  all.hidden = topUp.length + topDown.length >= causes.length;
  byId('evidence-all-summary').textContent = `전체 요인 ${causes.length}개 보기`;
  byId('evidence-factors').replaceChildren(...(all.hidden ? [] : causes.map(evidenceRow)));

  const cutawayFactor = ownFactors?.find(([direction, , , part]) => direction === 'up' && part);
  // 위험 비중 1위 부위가 고장 이력 묶음처럼 단면도 위치가 없으면, 단면도는 다음 순위 부위를 강조한다 → 그 사실을 문구로 알린다 (QA 2026-12-11)
  const topPart = ownFactors?.find(factor => factor[4]?.kind === 'part');
  const skipped = cutawayFactor && topPart && topPart !== cutawayFactor && !topPart[3] ? topPart[4].name : null;
  evidenceOverlay.showCutaway(cutawayFactor, skipped ? `${predictionContext} · 비중 1위 부위(${skipped})는 설비 위치가 없어 다음 순위 부위를 표시` : predictionContext);
  evidenceOpener = trigger;
  lockPageScroll();
  evidenceDrawer.showModal();
  evidenceOverlay.panel.scrollTop = 0;
}
