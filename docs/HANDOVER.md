# 대시보드 실데이터 연동 인수인계

`legacy/`(옛 `lab/team-workspace`) 대시보드를 데모 데이터(`demo_fleet.json`)에서 **실제 모델 결과 DB**로 바꾼 작업의 인수인계 문서입니다.
작성: 2026-12-01

---

## 1. 한 줄 요약

냉각 손실 조기경보 모델(현재 활성 `cooling_3h12h_v1.0`, 3시간·12시간 예측. 활성 버전은 `/api/v1/models` 의 `active_version` 참조)이 **테스트 구간(각 장비 70~100%)**을 미리 추론한 결과를 PostgreSQL에 넣고,
대시보드가 `wafers-core` API를 통해 읽어 **재생(시간 흐름)** 형태로 보여줍니다.

```
[브라우저] ──▶ [대시보드 서버 :8774]  ──(로그인·역할 확인 후 전달)──▶ [wafers-core API :8000] ──▶ [PostgreSQL :5432]
              lab/team-workspace                                     api/app/dashboard.py           predictions / alarms /
              dashboard_server.py                                    api/app/work_orders.py          alarm_causes / work_orders ...
```

- 모델을 실시간으로 돌리는 게 **아니라**, 미리 계산된 결과를 재생합니다 (A안).
- 실시간 추론(B안: 원본 센서 parquet → `ml/scripts/streaming.py` → DB)은 원본 데이터가 없어 미구현입니다.

---

## 2. 실행 방법

### 2-1. 필요한 파일 (git에 없음 — 팀 드라이브에서 받기)
| 파일 | 풀 위치 | 내용 |
|---|---|---|
| `wafers_model_v1.zip` | `wafers-core/outputs/models/` | 모델 번들·매니페스트·피처 매핑 |
| `db_export.zip` | `wafers-core/outputs/` (안에 `db_export/`, `final_system/`, `operating_points/`) | 테스트 구간 예측·경보·원인 CSV |

### 2-2. DB + core API (`wafers-core` 루트)
```powershell
copy .env.example .env            # POSTGRES_PASSWORD 수정
docker compose up -d --build
# 스키마: 모델 테이블 8개 + 작업지시 테이블
Get-Content db/sql/001_schema_plain.sql | docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
Get-Content db/sql/002_work_orders.sql  | docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
Get-Content db/sql/003_maintenance_logs.sql | docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
# 백필 (conda env: wafers)
conda env create -f environment.yml
conda run -n wafers pip install -r db/load/requirements.txt
conda run -n wafers python -B db/load/backfill.py --source outputs/models --export-dir outputs/db_export --load
conda run -n wafers python -B db/load/validate.py --source outputs/models --export-dir outputs/db_export --database
```
정상 적재 행수: predictions 377,421 / alarms 431 / alarm_causes 7,758 / alarm_state 20 / evaluation_metrics 1,380.

확인: http://localhost:8000/api/fleet/summary

### 2-3. 대시보드 (`wafers-dashboard/legacy`, 옛 `lab/team-workspace`)
```powershell
conda run -n wafers pip install -r requirements.txt
conda run --no-capture-output -n wafers python preview.py               # 이 PC만
conda run --no-capture-output -n wafers python preview.py --host 0.0.0.0  # 같은 네트워크 공유
```
- 시작 시 터미널에 계정·비밀번호 출력 (실행할 때마다 바뀜). 고정하려면 `WAFERS_DEMO_OPERATIONS_PASSWORD`, `WAFERS_DEMO_MAINTENANCE_PASSWORD` 환경변수.
- 운영팀 ID `asdf`, 정비팀 ID `lab-maintenance`.
- 같은 망 공유 시 Windows 방화벽에서 8774 인바운드 허용 필요 (관리자 PowerShell):
  `New-NetFirewallRule -DisplayName "WAFERS Dashboard 8774" -Direction Inbound -Protocol TCP -LocalPort 8774 -RemoteAddress LocalSubnet -Action Allow -Profile Any`
- 환경변수: `WAFERS_CORE_API`(기본 `http://127.0.0.1:8000`), `WAFERS_DATA_SOURCE=demo`(예전 데모 화면으로 되돌리기).
- JS 수정 후 화면이 안 바뀌면 브라우저 **Ctrl+F5** (캐시).

---

## 3. 화면별 데이터

| 화면 | 데이터 | 재생 시각 연동 |
|---|---|---|
| 상단 재생 막대 (모든 화면 헤더) | 재생/일시정지·처음으로·마지막 시점·속도(4초~6시간/초)·슬라이더. 새 경보는 우측 상단 알림 | — |
| 현황 KPI (전체/감시/확인 필요/활성 경보) | `/api/fleet/summary` | ✅ |
| 현황 위험도 추이 차트 | `/api/fleet/trend` (평균·최대 P1, P1 임계선, 시간당 경보) | ✅ |
| 현황 상태 원그래프·운영 알림 | `/api/tools` | ✅ |
| 설비 배치도·목록 (운영/정비) | `/api/tools` | ✅ |
| 장비 상세 위험도 차트 | `/api/tools/{id}/predictions` (최근 12h·10분 간격, P1(3시간) 실선·P2(12시간) 점선·임계선·경보 시점) | ✅ |
| 알람 카드 (원인 부위·권장 점검·세부 원인) | `/api/alarms/{id}` (TreeSHAP 18피처) | ✅ |
| 정비팀 절개도 | 경보 원인 부위 → 부품 강조 (`lab-fleet.js` `SUBSYSTEM_PART`) | ✅ |
| 정비 기록 (설비 화면, 장비 선택 시) | `/api/maintenance-logs` 저장·수정·삭제 (메인 DB `maintenance_logs`) | — |
| 정비 업무 (작업지시·결재) | `/api/work-orders` (메인 DB `work_orders`) | ❌ (§6-1) |
| 현황 상단 결재 카드 4개 | 작업지시 집계 | ❌ (§6-1) |

### 상태 판정 (`api/app/dashboard.py` `_status`)
| 상태 | 조건 (위에서부터 우선) |
|---|---|
| 우선 점검 `priority` | 활성 P1 경보 (3시간 내 냉각 손실) |
| 관찰 강화 `watch` | 활성 P2 경보 (12시간 내) |
| 판단 보류 `hold` | 마지막 식각 후 30분+ 비가동 (`is_fresh=false`) — 고장 아님. 테스트 구간 체크포인트의 44%가 비가동 |
| 관찰 강화 `watch` | 고압 재가동 규칙 R2/R4 |
| 정상 `normal` | 그 외 |

### 시간 규칙 (중요)
- PHM 2018 시각은 익명화되어 **장비마다 몇 달씩 어긋나 있음** → 공통 시각 하나로 보면 대부분 보류.
- 그래서 재생 시각 = **각 장비의 테스트 시작 + 경과 시간** (`replay_minutes`). 화면 표기 `D+일 시:분:초`.
- 재생 안 할 때(마지막 시점) = 각 장비의 마지막 체크포인트.
- 모델 예측은 10분 간격 → 화면 데이터도 10분마다 바뀜 (4초/초면 2분 30초에 한 번).

---

### 모델 목록 (`GET /api/v1/models`)
모델 정보 창·모델 선택 창이 읽는 응답이다. 수치는 예시가 아니라 **서버 값 참조**(여기에 적지 않음).

| 필드 | 뜻 |
|---|---|
| `active_version` | 지금 활성 모델 버전 (예: `cooling_3h12h_v1.0`) |
| `models[]` | 등록된 버전 목록. 줄마다 `version`, `display_name`, `status`, `is_active`, `active_tools`·`available_tools`·`tool_count`, `recall`·`f2`·`fa_per_tool_week`, `metrics['20_tools']`(`event_coverage_rate`, `dispatch_hit_rate`, `median_lead_hours`, `total_events`, `missed` 등), `eval_window`, `gate_verdict`·`gate`(`fa_cap`, `reason`), `can_activate`·`can_rollback`·`requires_force`·`blocked_reason` |
| `control_enabled` | 대시보드에서 버전 전환을 허용하는지 |
| `replay_minutes`, `as_of_sec`, `source` | 조회 시점과 출처 |

- 현재 기준값: `cooling_3h12h_v1.0` 의 `thr_p1=0.081336`(8.1%), `thr_p2=0.127950`(12.8%). 다른 버전이면 `/api/tools/{id}/predictions` 의 `thr_p1`·`thr_p2`(서버 값)를 따른다.
- 이 경로가 없는 서버(404)에서는 모델 정보 창이 버전별 고정값(`dashboard/js/model-catalog.js`)을 쓰고 '확인 중'으로 표시한다.

## 4. 바뀐 파일

### wafers-core
| 파일 | 내용 |
|---|---|
| `api/app/dashboard.py` (신규) | 조회 API: `/api/fleet/summary`, `/api/fleet/trend`, `/api/tools`, `/api/tools/{id}`, `/api/tools/{id}/predictions`, `/api/alarms/{id}`, `/api/meta/model`, `/api/meta/features` |
| `api/app/work_orders.py` (신규) | 작업지시: `GET /api/work-orders`, `POST /api/work-orders/sync`, `POST /api/work-orders/{tool_id}/transition` |
| `api/app/main.py` | 위 두 라우터 등록 |
| `db/sql/002_work_orders.sql` (신규) | `work_orders`, `work_history` 테이블 |
| `db/sql/003_maintenance_logs.sql`, `api/app/maintenance_logs.py` (신규) | 정비 기록 테이블·API (`GET/POST /api/maintenance-logs`, `PUT/DELETE /api/maintenance-logs/{id}`) |
| `docs/API_DASHBOARD.md` (신규) | API 명세·결정 사항 |

### wafers-dashboard (`legacy/`, 옛 `lab/team-workspace/`)
| 파일 | 내용 |
|---|---|
| `app/dashboard_server.py` | core API 프록시 (로그인·역할 확인), 작업지시를 메인 DB로, 서버 시작 시 작업지시 동기화 |
| `preview.py` | `--host` 옵션 (같은 망 공유) |
| `src/config.py` | 서버 기본값, Core 주소, 데모 및 화면 파일 경로 |
| `src/core_client.py` | Core 요청과 오류 처리 |
| `app/web/assets/maintenance-log.js` | 정비 기록 패널 (시간·구분·내용 저장/수정/삭제, 작성자=로그인 계정) |
| `app/web/assets/replay.js` | 공용 재생 막대 (헤더 한 줄, sessionStorage로 메뉴 이동 시 유지, 경보 알림) |
| `app/web/assets/dashboard.js` | 운영 화면: 실데이터, 위험도 차트, 알람 카드, 위험도 추이 차트 |
| `app/web/assets/maintenance.js` | 정비 화면: 실데이터, 위험도 차트, 원인 부위, 절개도 연동 |
| `app/web/assets/lab-fleet.js` | 공용 모듈 레코드·위험도 차트 마크업·부위→부품 매핑 |
| `app/web/assets/workspace.js` | 정비 업무: 냉각 손실 문구, 원인 부위·권장 조치 실데이터 |
| `app/web/assets/lab-strings.js`, `app/web/assets/login.js`, `app/web/`의 HTML | "데모" 문구 제거, KPI·로그인 상태를 활성 경보로 |
| `app/web/ion-mill.html` | `part`/`desc` 파라미터로 부품 강조 |

---

## 5. 결정 사항
- 한 페이지 구성: 좌측 메뉴 숨김, 로그인 후 두 팀 모두 `/equipment`가 첫 화면 (`/dashboard`, `/maintenance-work`는 주소로만 접근).
- 냉각 압력 값(σ) 표시 제거 → 위험 확률(P1/P2)로 대체.
- 로그인·역할(운영/정비)은 대시보드 서버 세션 유지, core API는 내부 호출만.
- 작업지시는 메인 DB. 작업 처리자(actor/역할)는 브라우저 값이 아니라 서버 세션 값으로 기록.
- 고장 유형은 "냉각 손실"(저압+누출 통합)과 "고압 규칙"만. 저압/누출 구분(Stage 2)은 비활성이라 표시 안 함.
- 작업지시 승인 → 경보 `in_progress`, 가동 복귀 → `resolved`.

---

## 6. 남은 일 / 주의

1. **정비 업무가 재생 시각과 안 맞음** — 작업지시 13건은 서버 시작 시 "장비별 가장 최근 경보"로 한 번 생성, 기한은 실제 오늘 날짜. 재생 중 경보 발생 시 작업지시 생성 + 재생 시계 기준 기한으로 바꾸는 작업 필요.
2. **실제 고장 시점 미표시** — `outputs/final_system/final_event_classification.csv`에 실제 고장 191건(사전 경보 103 / 커버 20 / 늦음 2 / 놓침 50 / 관측불가 16)이 있으나 DB·화면에 없음. 차트에 표시하면 "경보 → 고장" 시연이 명확해짐. (첫 실제 고장: 재생 D+0 06:53, 09M01 압력 저하)
3. **core API(8000) 무인증** — docker가 모든 인터페이스에 열어 둠. 대시보드는 같은 PC에서만 호출하므로 외부 공유 시 8000은 방화벽에서 열지 말 것 (또는 compose에서 `127.0.0.1:8000`으로 제한).
4. **데모 모드 잔존** — `WAFERS_DATA_SOURCE=demo` 경로에서 `data/demo/demo_fleet.json`과 `app/demo_work_orders.py`(SQLite)를 사용.
5. **B안(실시간 추론)** — 원본 parquet 20개 + `faults.parquet` + `manifest.json` 필요. 원본은 DB에 넣지 않고 파일로 두고 워커가 직접 읽는 구조 권장.
6. 대시보드 작업지시를 처음 상태로 되돌리려면: `DELETE FROM work_history; DELETE FROM work_orders;` 후 대시보드 서버 재시작 (자동 재생성). 경보 상태는 `UPDATE alarms SET ops_status='expired';`.
