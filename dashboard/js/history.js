// 최근 조치 기록: 필터·삭제·되돌리기·정렬, 브라우저 저장, 입력 양식과 달력.
// 일반 script(전역 범위 공유): 최상위 이름이 다른 파일과 겹치면 안 된다. 로드 순서는 index.html 참고.
'use strict';

// ===== 조치 기록 보강 =====
const maintStatuses = {
  progress: { label: '진행 중', tone: 'watch' },
  hold: { label: '보류', tone: 'idle' },
  done: { label: '완료', tone: 'normal' }
};
const historyFilters = {
  all: { label: '전체', match: () => true },
  open: { label: '진행 중·보류', match: record => record.status === 'progress' || record.status === 'hold' },
  alarm: { label: '경보 관련', match: record => Boolean(record.alarmId) }
};
let historyFilter = 'all';

function renderHistoryFilter(records) {
  // 필터 버튼마다 해당 기록 수를 함께 보여준다
  byId('history-filter').replaceChildren(...Object.entries(historyFilters).map(([key, filter]) => {
    const button = element('button', 'history-control', `${filter.label} ${records.filter(filter.match).length}`);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(key === historyFilter));
    button.setAttribute('aria-controls', 'history-list');
    button.addEventListener('click', () => {
      historyFilter = key;
      clearMarker();
      renderHistory();
      byId('history-filter').querySelector('[aria-pressed="true"]').focus();
    });
    return button;
  }));
  byId('history-filter').hidden = records.length === 0;
}

let lastDeleted = null;   // 방금 지운 기록 { key, value, moduleId, title, timer } — 되돌리기용
function deleteHistory(key, title) {
  let value = null;
  try {
    value = localStorage.getItem(key);          // 되돌리기 위해 지우기 전 내용을 보관
    localStorage.removeItem(key);
  } catch {
    // 지울 수 없는 환경이면 목록만 다시 그린다
  }
  clearTimeout(lastDeleted?.timer);
  lastDeleted = value ? { key, value, moduleId: selected.id, title } : null;
  if (lastDeleted) lastDeleted.timer = setTimeout(() => { lastDeleted = null; renderHistory(); }, 10000);   // 10초 뒤 안내 사라짐
  clearMarker();
  renderHistory();
  byId('announcement').textContent = `${selected.id} ${title} 기록을 삭제했습니다. 10초 안에 되돌릴 수 있습니다.`;
  (byId('history-undo-button') ?? historyAdd).focus();
}
function undoDeleteHistory() {
  if (!lastDeleted) return;
  try { localStorage.setItem(lastDeleted.key, lastDeleted.value); } catch { /* 저장 못 하면 그대로 */ }
  const { title } = lastDeleted;
  clearTimeout(lastDeleted.timer);
  lastDeleted = null;
  renderHistory();
  byId('announcement').textContent = `${title} 기록을 되돌렸습니다.`;
  historyAdd.focus();
}

// 고른 모듈의 조치 기록 (예시·서버 기록 + 브라우저 저장 기록). 최신순.
function moduleRecords(module) {
  // 예시 기록(배열)과 브라우저 저장 기록(객체)을 같은 모양으로 맞춘다
  const examples = (module?.history ?? []).map(([time, title, detail, alarm, meta = {}]) => ({ time, title, detail, alarm, ...meta }));
  const everyRecord = module ? [...examples, ...savedHistory(module.id)] : [];
  // 서버 모드에서는 화면 기준 시각(재생 시점) 이후의 기록을 숨긴다 — 그 시점에는 아직 없던 기록이므로
  const serverMode = isServerMode();
  const allRecords = serverMode ? everyRecord.filter(record => !(Date.parse(record.time) > snapshotAt + 59999)) : everyRecord;   // 분 단위 표기라 1분 여유
  allRecords.sort((a, b) => Date.parse(b.time) - Date.parse(a.time) || flowRank(b) - flowRank(a));
  closeFinishedRecords(allRecords, module);
  return { everyRecord, allRecords };
}

// ===== 정비 진행 단계 (조치 기록 정렬·완료 처리용) =====
// 다음 조치 제안(이 단계로 다음 할 일을 고르던 부분)은 로컬 전용 legacy/removed-cards/next-action-card.js 에 보관했다 (저장소에는 없음).
const RETURN_TAG = '[가동 복귀 확인]';   // 가동 복귀 확인 기록 = 작업 구분 '기타' + 이 머리말
const flowSteps = {
  depart: { rank: 1, label: '정비 출발' },
  arrive: { rank: 2, label: '현장 도착' },
  inspect: { rank: 3, label: '점검·조치' },
  done: { rank: 4, label: '조치 완료' },
  return: { rank: 5, label: '가동 복귀 확인' }
};

// 기록 1건의 작업 구분 → 진행 단계. 모르는 값·기타는 'other' (가동 복귀 확인 머리말이면 'return')
function recordStep(record) {
  if (record.kind === 'alarm') return 'alarm';
  const type = record.logType ?? [...logTypeLabels].find(([, label]) => label === record.title)?.[0];
  if (type === 'other' && String(record.detail ?? '').startsWith(RETURN_TAG)) return 'return';
  return flowSteps[type] ? type : 'other';
}
function flowRank(record) {
  return flowSteps[recordStep(record)]?.rank ?? 0;
}

// 같은 경보에 완료 기록이 있으면 그보다 앞선 진행 중·보류 기록은 닫힌 것으로 본다 (표시 상태 = 완료)
// 상향 경보(활성)와 그 이전(상위) 경보는 같은 건으로 묶는다
function closeFinishedRecords(records, module) {
  const alarm = module?.alarm;
  const group = id => (alarm?.parentId != null && String(id) === String(alarm.parentId) ? String(alarm.id) : String(id));
  const lastDone = new Map();
  records.forEach(record => {
    const step = recordStep(record);
    if (record.alarmId == null || (step !== 'done' && step !== 'return')) return;
    const at = Date.parse(record.time);
    if (!(lastDone.get(group(record.alarmId)) >= at)) lastDone.set(group(record.alarmId), at);
  });
  records.forEach(record => {
    // 가동 복귀 확인 기록(작업 구분 기타 + 머리말)은 제목·상태를 그 뜻대로 보여 준다
    if (recordStep(record) === 'return') Object.assign(record, { title: flowSteps.return.label, status: 'done' });
    if (record.kind === 'alarm' || record.alarmId == null || record.status === 'done') return;
    const doneAt = lastDone.get(group(record.alarmId));
    if (doneAt >= Date.parse(record.time) && ['depart', 'arrive', 'inspect', 'other'].includes(recordStep(record))) {
      record.status = 'done';
      record.closedByDone = true;
    }
  });
}

function renderHistory() {
  const list = byId('history-list');
  list.replaceChildren();
  chartHistoryList.replaceChildren();
  alarmMarkerButtons = [alarmTrigger];
  byId('history-module').textContent = selected ? `${selected.id} · 조치 시각 KST` : '';
  const { everyRecord, allRecords } = moduleRecords(selected);
  const futureCount = everyRecord.length - allRecords.length;
  renderHistoryFilter(allRecords);
  const records = allRecords.filter(record => historyFilters[historyFilter].match(record));
  if (!records.length) list.append(element('li', 'history-empty', allRecords.length ? `${historyFilters[historyFilter].label} 기록이 없습니다.` : '등록된 조치 기록이 없습니다.'));

  records.forEach(({ time, title, detail, alarm, operator, status, alarmId, kind, key }) => {
    const canMark = canMarkTime(time);
    const item = element('li');
    const record = element(canMark ? 'button' : 'div', canMark ? 'record record-button' : 'record');
    const date = element('time', 'mono', dateText(time));
    date.dateTime = time;
    record.append(date, element('strong', 'record-event', title), element('span', 'record-detail', detail));
    // 메타 줄: 처리 상태 · 작성자 · 연결된 경보 · 저장 위치
    const meta = element('span', 'record-meta');
    if (kind === 'alarm') meta.append(element('span', 'status-tag status-priority', '경보'));
    else if (status) meta.append(element('span', `status-tag status-${maintStatuses[status].tone}`, maintStatuses[status].label));
    if (operator) meta.append(element('span', null, operator));
    if (alarmId && kind !== 'alarm') meta.append(element('span', 'record-alarm', `경보 #${alarmId}`));
    if (key) meta.append(element('span', 'record-saved','시스템'));
    record.append(meta);
    if (canMark) {
      record.type = 'button';
      record.setAttribute('aria-pressed', 'false');
      record.setAttribute('aria-controls', 'chart chart-marker');
      record.append(element('span', 'record-arrow', '그래프에서 보기 ↑'));   // 용어 정리 12
      const buttons = [record];
      if (alarm) {
        buttons.push(alarmTrigger);
        alarmMarkerButtons = buttons;
      }
      record.addEventListener('click', () => toggleMarker(record, buttons, time, title, alarm));

      if (chartHistoryList.childElementCount < 3) {
        const summary = element('button', 'history-control chart-history-button');
        summary.type = 'button';
        summary.setAttribute('aria-pressed', 'false');
        summary.setAttribute('aria-controls', 'chart chart-marker');
        const shortDate = element('time', 'mono', dateText(time).slice(5));
        shortDate.dateTime = time;
        summary.append(shortDate, element('strong', null, title));
        buttons.push(summary);
        summary.addEventListener('click', () => toggleMarker(summary, buttons, time, title, alarm));
        const summaryItem = element('li');
        summaryItem.append(summary);
        chartHistoryList.append(summaryItem);
      }
    }
    item.append(record);
    if (key) {
      // 브라우저에 저장한 시안 기록만 삭제할 수 있다
      item.classList.add('has-delete');
      const remove = element('button', 'record-delete', '삭제');
      remove.type = 'button';
      remove.setAttribute('aria-label', `${dateText(time)} ${title} 기록 삭제`);
      remove.addEventListener('click', () => deleteHistory(key, title));
      item.append(remove);
    }
    list.append(item);
  });
  // 방금 지운 기록이 있으면 목록 맨 위에 되돌리기 안내
  if (lastDeleted && lastDeleted.moduleId === selected?.id) {
    const undo = element('li', 'history-undo');
    const button = element('button', 'history-control', '되돌리기');
    button.type = 'button';
    button.id = 'history-undo-button';
    button.addEventListener('click', undoDeleteHistory);
    undo.append(element('span', null, `"${lastDeleted.title}" 기록을 삭제했습니다.`), button);
    list.prepend(undo);
  }
  if (futureCount) list.append(element('li', 'history-future', `재생 시점 이후 기록 ${futureCount}건은 숨겼습니다.`));   // 숨긴 수 안내
  byId('chart-history-empty').hidden = chartHistoryList.childElementCount !== 0;
}

function historyPrefix(moduleId) {
  return `wafers.option-2-split.maintenance-log.${moduleId}.`;
}

function savedHistory(moduleId) {
  try {
    return Object.keys(localStorage).filter(key => key.startsWith(historyPrefix(moduleId))).flatMap(key => {
      try {
        const log = JSON.parse(localStorage.getItem(key));
        const title = logTypeLabels.get(log?.log_type);
        if (title && typeof log.logged_at === 'string' && Number.isFinite(Date.parse(log.logged_at)) && typeof log.content === 'string') {
          // 이전 버전 기록에는 상태·작성자가 없으므로 작업 구분으로 상태를 추정한다
          const status = maintStatuses[log.maint_status] ? log.maint_status : log.log_type === 'done' ? 'done' : 'progress';
          return [{ time: log.logged_at, title, detail: log.content, status, operator: log.operator ?? demoUsers.maintenance, alarmId: log.alarm_id ?? null, logType: log.log_type, key }];
        }
      } catch {
        // 읽을 수 없는 기록은 목록에서 건너뛴다.
      }
      return [];
    });
  } catch {
    return [];
  }
}

function setHistoryDate(value) {
  historyForm.elements.logged_on.value = value;
  byId('history-date-value').textContent = value.replaceAll('-', '.');
}

function renderHistoryCalendar(moveFocus = false) {
  const first = new Date(calendarCursor);
  first.setUTCDate(1);
  const month = first.getUTCMonth();
  const today = kstDate.format(boardNow());   // 달력의 '오늘' 표시도 화면 기준 날짜로
  const selectedDate = historyForm.elements.logged_on.value;
  byId('history-calendar-month').textContent = `${first.getUTCFullYear()}년 ${month + 1}월`;

  const days = document.createDocumentFragment();
  for (let i = 0; i < first.getUTCDay(); i++) days.append(element('span'));
  for (const date = new Date(first); date.getUTCMonth() === month; date.setUTCDate(date.getUTCDate() + 1)) {
    const value = date.toISOString().slice(0, 10);
    const button = element('button', 'history-calendar-day mono', String(date.getUTCDate()));
    button.type = 'button';
    button.dataset.date = value;
    button.tabIndex = date.getUTCDate() === calendarCursor.getUTCDate() ? 0 : -1;
    button.setAttribute('aria-label', historyCalendarLabel.format(date));
    button.setAttribute('aria-pressed', String(value === selectedDate));
    if (value === today) button.setAttribute('aria-current', 'date');
    days.append(button);
  }
  historyCalendarDays.replaceChildren(days);
  if (moveFocus) historyCalendarDays.querySelector('[tabindex="0"]').focus({ preventScroll: true });
}

function setHistoryCalendarOpen(open) {
  historyCalendar.hidden = !open;
  historyDateButton.setAttribute('aria-expanded', String(open));
  if (!open) return;

  calendarCursor = new Date(`${historyForm.elements.logged_on.value}T00:00:00Z`);
  historyCalendar.classList.remove('is-above');
  renderHistoryCalendar();
  const bounds = historyCalendar.getBoundingClientRect();
  historyCalendar.classList.toggle('is-above', bounds.bottom > window.innerHeight && historyDateButton.getBoundingClientRect().top > bounds.height + 6);
  historyCalendarDays.querySelector('[tabindex="0"]').focus({ preventScroll: true });
}

function shiftHistoryMonth(offset) {
  calendarCursor.setUTCDate(1);
  calendarCursor.setUTCMonth(calendarCursor.getUTCMonth() + offset);
  renderHistoryCalendar();
}

function rememberHistoryDraft() {
  if (!selected || historyForm.hidden) return;
  const { logged_on, logged_time, log_type, content, maint_status, link_alarm } = historyForm.elements;
  historyDrafts.set(selected.id, {
    date: logged_on.value,
    time: logged_time.value,
    type: log_type.value,
    status: maint_status.value,
    linkAlarm: link_alarm.checked,
    content: content.value
  });
}

function setHistoryFormOpen(open) {
  const draft = historyDrafts.get(selected?.id);
  setHistoryCalendarOpen(false);
  historyForm.hidden = !open;
  historyAdd.setAttribute('aria-expanded', String(open));
  historyAdd.textContent = !open && draft ? '초안 이어쓰기' : '+ 조치 기록';
  historyFormError.hidden = true;
  historyForm.reset();
  if (!open) return;

  const { logged_time, log_type, content, maint_status, link_alarm } = historyForm.elements;
  // 선택한 모듈에 경보가 있으면 '경보 연결' 체크를 보여준다
  const alarm = selected?.alarm;
  byId('history-link-alarm').hidden = !alarm;
  byId('history-link-alarm-text').textContent = alarm ? `${[clockText(alarm.firedAt), '경보'].filter(Boolean).join(' ')}(#${alarm.id})와 연결` : '';   // 발령 시각이 없으면 '경보(#id)와 연결'
  if (draft) {
    setHistoryDate(draft.date);
    logged_time.value = draft.time;
    log_type.value = draft.type;
    maint_status.value = draft.status ?? 'progress';
    link_alarm.checked = draft.linkAlarm ?? true;
    content.value = draft.content;
  } else {
    const now = boardNow();   // 새 조치 기록의 기본 날짜·시각 = 화면 기준 시각
    setHistoryDate(kstDate.format(now));
    logged_time.value = kstTime.format(now);
  }
  historyDateButton.focus();
}

function submitHistory(event) {
  event.preventDefault();
  if (!selected || historyForm.hidden) return;
  const { logged_on, logged_time, log_type, content } = historyForm.elements;
  const note = content.value.trim();
  if (!note) {
    historyFormError.textContent = '조치 내용을 입력해 주세요.';
    historyFormError.hidden = false;
    content.focus();
    return;
  }

  const { maint_status, link_alarm } = historyForm.elements;
  // 작성자는 로그인한 계정(결재 처리와 같은 이름), 경보 연결은 체크했을 때만
  const record = {
    logged_at: `${logged_on.value}T${logged_time.value}+09:00`, log_type: log_type.value, content: note,
    maint_status: maint_status.value, operator: actorName(),
    alarm_id: selected.alarm && link_alarm.checked ? selected.alarm.id : null
  };
  try {
    const key = historyPrefix(selected.id) + crypto.getRandomValues(new Uint32Array(4)).join('-');
    localStorage.setItem(key, JSON.stringify(record));
  } catch {
    historyFormError.textContent = '브라우저에 저장할 수 없습니다. 입력한 내용은 복사하거나 다시 저장할 수 있습니다.';
    historyFormError.hidden = false;
    return;
  }
  historyDrafts.delete(selected.id);
  setHistoryFormOpen(false);
  clearMarker();
  renderHistory();
  byId('announcement').textContent = `${selected.id} 조치 기록을 저장했습니다.`;
  historyAdd.focus();
}
