// 모델 버전별 고정 설명값 (모델 정보 창 전용). model-info.js 보다 먼저 읽는다.
// 일반 script(전역 범위 공유): 최상위 이름이 다른 파일과 겹치면 안 된다. 로드 순서는 index.html 참고.
//
// 키 = DB models.model_version. 서버 모드에서는 /api/tools 의 model_version(api-adapter.js 가 demo.model.version 에 넣음)으로 고른다.
// 버전·기준값(thr_p1·thr_p2)은 서버 값을 쓰고, 서버가 주지 않는 성능·구성만 여기 고정값으로 둔다.
// (성능 표 evaluation_metrics 는 로컬 시험 DB 에만 있고 develop API 로는 나오지 않아 DB 테이블을 늘리지 않고 고정값으로 처리)
// 이 목록에 없는 버전이 오면 화면은 성능 칸을 비우고 '등록되지 않음' 안내를 보인다.
'use strict';

// 화면 문구(향후 3시간·12시간)가 전제로 하는 예측 구간
const SCREEN_HORIZONS = [3, 12];

const MODEL_CATALOG = {
  // 3시간·12시간 모델 = 운영 기준 버전 (wafers-core 10단계: 01_train 재학습 → 릴리스 cooling_3h12h_v1.0).
  // 출처: wafers-core outputs/eval_3h12h.json (02_evaluate.py --with-ci, all_20_tools · P1_OR_P2, 시험 70~100%)
  'cooling_3h12h_v1.0': {
    horizons: [3, 12],
    thresholdExact: { six: '0.081336', day: '0.127950' },                 // manifest thr_p1·thr_p2 (55~70% 보정, 운영점 FA_2.0)
    falseAlarmBudget: '3시간 주 1.07회 · 12시간 주 2.0회 (장비당) · 재학습 승격 상한 주 2.0회',   // manifest cal_fa_wk_p1·p2
    metrics: {
      recall: 0.731, recallCounts: [125, 171],      // 관측 고장 171건 중 새 경보 89 + 켜진 경보 36
      precision: 0.292, precisionCounts: [165, 565], // 출동 565건 중 실제 고장을 덮은 165건 (dispatch_hit_rate)
      faPerWeek: 1.68, faTarget: 2.0,                // fa_per_tool_week · 보정 목표 2.0/주
      leadHours: 5.65,                               // median_lead_hours
      f2: 0.562
    },
    evalScope: '시험 구간 70~100% · 장비 20대 · 약 4.5개월 · 12시간 관측 창 고장 171건 · 사건·출동 단위 집계',
    structure: 'LightGBM·XGBoost·CatBoost 앙상블 · 3시간·12시간 합계 18모델',
    features: '18개 (고장 이력 8 · 센서·정비 10)'
  },
  // 6시간·24시간 재학습 1차본 (GitHub Release model-d0_unweighted_v1.1, 2026-12-10 retrain.yml 로 EC2 DB 적재)
  // 릴리스 status = rejected (승격 판정 hold: 20대·19대 재현율·F2 퇴행). 서버에서 강제 전환해야만 활성이 된다.
  // 값 출처: 릴리스 tar 안 bundle/final_ensemble_manifest.json(기준값·구간) · release.json metrics.20_tools(성능)
  'd0_unweighted_v1.1': {
    horizons: [6, 24],                                                    // manifest horizons_hours
    thresholdExact: { six: '0.234793', day: '0.344624' },                 // manifest thr_p1_cal_0p8_fa_wk / thr_p2_cal_1p5_fa_wk
    falseAlarmBudget: '6시간 주 0.8회 · 24시간 주 1.5회 (장비당)',        // manifest 기준값 이름(cal_0p8 / cal_1p5)
    metrics: {
      recall: 0.5769, recallCounts: [30, 52],       // event_coverage_rate · (new_alarm 28 + covered_by_active 2) / observable_events 52
      precision: 0.4248, precisionCounts: [48, 113], // dispatch_hit_rate · covering_unique_dispatches / total_dispatches
      faPerWeek: 0.955, faTarget: 1.5,               // fa_per_tool_week · gate.fa_cap
      leadHours: 12.27,                              // median_lead_hours
      f2: 0.5384                                     // f2
    },
    // 주의: v1.0 고정값(시험 구간 70~100%)과 평가 구간이 달라 숫자를 바로 비교하면 안 된다
    evalScope: '재학습 판정 구간 80~90% · 장비 20대 · 관측 가능 고장 52건 · 사건·출동 단위 집계 (승격 판정 보류)',
    structure: 'LightGBM·XGBoost·CatBoost 앙상블 · 6시간·24시간 합계 18모델 (학습 컷 80%, 기존 트리 수·가중치 고정)',
    features: '18개 (고장 이력 8 · 센서·정비 10)'
  },
  // 6시간·24시간 모델 (이전 운영 기준. EC2 는 cooling_3h12h_v1.0 으로 교체 예정, 비교용으로 남김)
  'd0_unweighted_v1.0': {
    horizons: [6, 24],
    thresholdExact: { six: '0.180233', day: '0.273669' },                 // manifest thresholds
    falseAlarmBudget: '6시간 주 0.8회 · 24시간 주 1.5회 (장비당)',
    metrics: {
      recall: 0.703, recallCounts: [123, 175],      // db/local/seed_local.sql evaluation_metrics (ml/docs/model_review_report.md §4)
      precision: 0.443, precisionCounts: [191, 431],
      faPerWeek: 1.07, faTarget: 1.5,
      leadHours: 11.75,
      f2: 0.629
    },
    evalScope: '시험 구간 70~100% · 장비 20대 · 약 4.5개월 · 24시간 관측 창 고장 175건 · 사건·출동 단위 집계',
    structure: 'LightGBM·XGBoost·CatBoost 앙상블 · 6시간·24시간 합계 18모델',
    features: '18개 (고장 이력 8 · 센서·정비 10)'
  }
};
