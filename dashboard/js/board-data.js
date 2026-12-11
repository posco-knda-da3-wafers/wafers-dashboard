// 예시 데이터와 화면 이름표: demo·demoFactors 는 서버 조회 연결 층(api-adapter.js)이 서버 값으로 바꿔 넣는다.
// 일반 script(전역 범위 공유): 최상위 이름이 다른 파일과 겹치면 안 된다. 로드 순서는 index.html 참고.
'use strict';

// 예시 데이터: 설비 상태, 위험도 기준과 예측값, 추이, 조치 기록.
const alarm03M02 = { id: 30302, firedAt: '2026-12-03T02:00:00+09:00', six: 20.1, horizon: 'six', title: '우선 조치 발령' };   // horizon: 경보 예측 구간 (six = 3시간)
// 예시 사용자 (ERD users.name). 실제 화면에서는 로그인 세션의 사용자 이름을 쓴다.
const demoUsers = { operations: '운영 책임자', maintenance: '설비 책임자' };
// 모델 성능·구성 설명값은 모델 버전별로 js/model-catalog.js 에 있다 (모델 정보 창 전용).

// 처음 선택 모듈 정하기: 주소 파라미터 → 시연 기본값(07M01)
function initialModuleId() {
  const fixed = '07M01';   // 시연 영상 기준 모듈 (03.08 01:10 시점에 07호기 M01을 바로 보여 준다)
  const asked = new URLSearchParams(location.search).get('module')?.trim().toUpperCase();   // ?module= 값 (대소문자 무시)
  return asked && /^\d{2}M\d{2}$/.test(asked) ? asked : fixed;   // 형식(예: 03M02)이 맞을 때만 주소 값을 쓴다
}

const demo = {
  snapshot: '2026-12-03T09:00:00+09:00',
  // 로그인 직후 처음 선택할 모듈: 주소 ?module=07M02 처럼 주면 그 모듈, 없으면 시연 기준 07호기 M01.
  // 해당 모듈이 데이터에 없으면 board.js·api-adapter.js 가 우선 점검 → 첫 모듈 순으로 대신 고른다.
  defaultModule: initialModuleId(),
  limits: { six: 8.1, day: 12.8 },
  // 경보 판정 설정 (ERD models.debounce_steps, cooldown_hours)
  // 활성 모델 (ERD models). 기준값 thr_p1·thr_p2는 위 limits와 같은 값이다.
  // 아래 구성·규칙 값은 발표 자료(최종 모델) 기준. 배포 시각·설정 식별값은 발표에 없어 뺐다.
  model: {
    // version: 예시 모드 값. 서버 모드에서는 /api/tools 의 model_version(DB models.model_version)으로 바뀐다.
    // 이름은 새 3시간·12시간 모델을 DB 로 내보낼 때 기본 이름(wafers-core ml/scripts/04_export_for_db.py)과 맞췄다.
    version: 'cooling_3h12h_v1.0', name: '냉각 손실 조기경보', isActive: true,
    // 판정 설정: DB models.debounce_steps·cooldown_hours 와 같은 값 (API 가 주지 않아 고정)
    debounceSteps: 2, cooldownHours: 12, p1Escalation: true, stepMinutes: 10, freshMinutes: 30,
    thresholdExact: { six: '0.081336', day: '0.127950' },   // 서버 원값(thr_p1·thr_p2)이 없을 때만 씀
    pressureRules: ['R2: 12시간 이상 정지 후 재가동 2시간 이내', 'R4: R2 또는 최근 24시간 고압 재발']
  },
  modules: [
    { id: '01M01', status: 'normal', six: 2.8, day: 4.9 },
    { id: '01M02', status: 'normal', six: 3.8, day: 6.4 },
    { id: '02M01', status: 'normal', six: 2.6, day: 4.3 },
    { id: '02M02', status: 'idle' },
    { id: '03M01', status: 'normal', six: 4.4, day: 7.1 },
    {
      id: '03M02', status: 'priority', six: 21.7, day: 28.1, alarm: alarm03M02,
      // 판정 진행 상태 (ERD alarm_states): 연속 초과 횟수, 경보 유지 종료 시각
      alarmState: { p1Consec: 2, p2Consec: 2, p1ActiveUntil: '2026-12-03T14:00:00+09:00' },
      action: '헬륨 유량 변동 · 현장 점검',
      // 경보 상세의 위험을 올린 부위 상위 3곳과 권장 조치 (예시. 서버 모드에서는 /api/alarms 상세 값으로 바뀐다)
      alarmAdvice: [
        { subsystem: '냉각유량 변동·제어이상', share: '46.2%', action: '헬륨 유량 조절기(MFC)와 밸브 개도 기록 확인' },
        { subsystem: '최근 고장 재발이력', share: '28.5%', action: '최근 7일 냉각 고장 조치 내용과 재발 원인 확인' },
        { subsystem: '진공·가스 계통 변동이상', share: '12.1%', action: '챔버 압력 게이지와 가스 라인 누설 점검' }
      ],
      workOrder: {
        id: 301, status: 'approval_pending', owner: '설비팀', due: '2026-12-03', task: '헬륨 유량 조절기 점검',
        note: '헬륨 유량 센서와 밸브 개도 기록을 확인하는 현장 점검 요청입니다.'
      },
      // 최근 12시간 1시간 칸 13개 (마지막 칸 = 기준 시각). 예전 24시간 예시 중 그래프에 쓰던 뒤쪽 13칸만 남겼다
      hourlySix: [14.4, 19.4, 18.2, 20.8, 17.9, 20.1, 21.5, 19.8, 22.7, 21.7, 23.6, 20.9, 21.7],
      hourlyDay: [20.4, 21.0, 22.0, 22.2, 23.6, 24.4, 25.5, 25.0, 26.3, 26.5, 27.7, 27.5, 28.1],
      history: [
        ['2026-12-03T08:42:00+09:00', '현장 점검 배정', '헬륨 유량 센서와 밸브 개도 확인 요청', null, { operator: '설비 책임자', status: 'progress', alarmId: alarm03M02.id }],
        [alarm03M02.firedAt, alarm03M02.title, `발령 당시 3시간 위험도 ${riskText(alarm03M02.six)}`, alarm03M02, { operator: '시스템', kind: 'alarm', alarmId: alarm03M02.id }],
        ['2026-12-02T16:30:00+09:00', '정기 점검 완료', '냉각수 공급 압력과 필터 상태 확인', null, { operator: '설비 책임자', status: 'done' }]
      ]
    },
    { id: '04M01', status: 'normal', six: 3.2, day: 5.0 },
    { id: '04M02', status: 'normal', six: 4.9, day: 8.0 },
    { id: '05M01', status: 'idle' },
    { id: '05M02', status: 'normal', six: 3.5, day: 6.6 },
    { id: '06M01', status: 'normal', six: 2.9, day: 5.4 },
    { id: '06M02', status: 'normal', six: 5.5, day: 8.7 },
    {
      id: '07M01', status: 'watch', six: 7.4, day: 15.5, action: '냉각 압력 드리프트 관찰',
      alarmState: { p1Consec: 0, p2Consec: 1, r2ActiveUntil: '2026-12-03T10:30:00+09:00' },
      workOrder: {
        id: 701, status: 'ordered', owner: '설비팀', due: '2026-12-04', task: '냉각부 점검 검토',
        note: '냉각 압력이 정비 기준에서 벗어난 시간대를 확인하고 점검 일정을 검토합니다.'
      },
      history: [['2026-12-03T08:35:00+09:00', '냉각 압력 추이 확인', '다음 점검에서 냉각 압력 계통 상태 확인 예정', null, { operator: '운영 책임자', status: 'hold' }]]
    },
    { id: '07M02', status: 'normal', six: 3.9, day: 5.8 },
    { id: '08M01', status: 'normal', six: 4.2, day: 6.8 },
    { id: '08M02', status: 'normal', six: 2.6, day: 4.8 },
    {
      id: '09M01', status: 'normal', six: 5.0, day: 7.6,
      history: [['2026-12-02T14:40:00+09:00', '센서 상태 점검', '센서 고정 상태와 신호 확인', null, { operator: '설비 책임자', status: 'done' }]]
    },
    {
      id: '09M02', status: 'watch', six: 6.7, day: 13.7, action: '회전각 변동 관찰',
      alarmState: { p1Consec: 0, p2Consec: 1, r4ActiveUntil: '2026-12-03T11:00:00+09:00' },
      history: [['2026-12-03T07:50:00+09:00', '회전각 신호 확인', '회전각 변동성 증가로 관찰 유지', null, { operator: '운영 책임자', status: 'progress' }]]
    },
    { id: '10M01', status: 'idle' },
    { id: '10M02', status: 'normal', six: 3.7, day: 5.9 }
  ]
};

// 모듈·예측 구간별 시연용 기여 요인. 네 번째 값은 절면도에서 짚을 부품 키입니다.
// 요인 이름은 발표 자료의 최종 18피처 이름을 쓴다 (설명 문장은 화면 확인용 가정).
// 2026-12-10: '6h 변동성'의 '6h'는 예측 구간(3·12시간)과 헷갈려 화면 이름에서 뺐다 ('냉각유량 변동성')
const demoFactors = {
  '03M02': {
    six: [
      ['up', '냉각유량 변동성', '최근 냉각 유량이 평소보다 크게 흔들린 상황을 가정했습니다.', 'flow'],
      ['up', '직전 냉각손실 경과시간', '앞선 냉각 손실 이후 지난 시간이 짧은 상황을 반영했습니다.'],
      ['down', '냉각압력 정비기준 드리프트', '냉각 압력은 정비 기준 안에 머문 상황을 가정했습니다.']
    ],
    day: [
      ['up', '냉각유량 변동성', '최근 12시간 동안 유량 변동이 여러 차례 나타난 상황을 가정했습니다.', 'flow'],
      ['up', '최근 7일 고장 횟수', '최근 일주일 안에 냉각 고장이 되풀이된 상황을 반영했습니다.'],
      ['down', '냉각압력 정비기준 드리프트', '냉각 압력은 정비 기준 안에 머문 상황을 가정했습니다.']
    ]
  },
  '07M01': {
    six: [
      ['up', '냉각압력 정비기준 드리프트', '냉각 압력이 정비 기준값에서 벗어난 상황을 가정했습니다.', 'sensor'],
      ['down', '냉각유량 변동성', '같은 구간에서 냉각 유량 변동이 작은 상황을 가정했습니다.']
    ],
    day: [
      ['up', '냉각압력 정비기준 드리프트', '여러 측정 구간에서 압력 드리프트가 이어진 상황을 가정했습니다.', 'sensor'],
      ['down', '직전 냉각손실 경과시간', '최근 냉각 손실 이후 시간이 꽤 지난 상황을 가정했습니다.']
    ]
  },
  '09M02': {
    six: [
      ['up', '웨이퍼 회전각 변동성', '최근 회전각이 평소보다 크게 흔들린 상황을 가정했습니다.', 'holder'],
      ['down', '냉각유량 변동성', '직전 구간의 냉각 유량이 안정적인 상황을 가정했습니다.']
    ],
    day: [
      ['up', '웨이퍼 회전각 변동성', '최근 12시간 동안 회전각 변동이 되풀이된 상황을 가정했습니다.', 'holder'],
      ['down', '냉각압력 정비기준 드리프트', '관찰 기간 동안 냉각 압력이 정비 기준 안에 머문 상황을 가정했습니다.']
    ]
  },
  normal: {
    six: [['down', '최근 냉각 신호 안정', '짧은 관측 구간의 유량과 압력이 안정적인 상황을 가정했습니다.']],
    day: [['down', '이상 징후 반복 빈도 낮음', '최근 12시간 동안 냉각 신호의 반복적인 이상이 적은 상황을 가정했습니다.']]
  }
};

const horizonLabels = { six: '향후 3시간', day: '향후 12시간' };
// 용어 정리(2026-12-11): 확인 대상 → 점검 대상, 우선 → 우선 점검
const statusLabels = { attention: '점검 대상', work: '미완료 작업', total: '전체', normal: '정상', watch: '관찰', priority: '우선 점검', idle: '대기' };
// 작업지시 상태 (예시). 상태를 바꾸던 다음 조치 카드는 로컬 전용 legacy/removed-cards 에 보관했다 (저장소에는 없음).
// '미완료 작업' 필터를 위해, 예전에 그 카드에서 바꿔 브라우저에 남은 상태만 읽어 반영한다.
const workKey = moduleId => `wafers.option-2-split.work-order.${moduleId}`;
const workOrderStatusKeys = ['ordered', 'approval_pending', 'rejected', 'approved', 'completed', 'returned'];
function restoreWorkOrderStatus(module) {
  if (!module.workOrder) return;
  try {
    const saved = JSON.parse(localStorage.getItem(workKey(module.id)));
    if (workOrderStatusKeys.includes(saved?.status) && Array.isArray(saved.events)) module.workOrder.status = saved.status;
  } catch {
    // 저장 값을 못 읽으면 데이터의 상태 그대로
  }
}
