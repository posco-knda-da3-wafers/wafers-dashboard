# WAFERS 팀별 업무 대시보드

> **온라인 체험판 (48시간 실측 구간 재생)**: [**대시보드 바로 열어보기**](https://posco-knda-da3-wafers.github.io/wafers-dashboard/login.html)
> 로그인 화면에서 **운영으로 로그인 / 설비로 로그인**을 누르면 백엔드 서버 없이도 `cooling_3h12h_v1.0` 실제 평가 구간 48시간을 **▶ 재생 · 배속 · 슬라이더**로 바로 체험할 수 있습니다.

설비 모듈의 냉각 고장 위험도를 보여 주고, 경보 확인부터 조치 기록까지 운영팀과 설비팀의 업무를 한 화면에서 이어 주는 대시보드입니다.

| 구분 | 위치 | 상태 |
|---|---|---|
| **2안 분리형 (최종 화면)** | `dashboard/index.html` (로그인: `dashboard/login.html`) | 서버 데이터를 표시(운영 모델 `cooling_3h12h_v1.0`, 3시간·12시간 예측). 경보 확인·조치 기록은 이 브라우저에만 저장 |
| 실행 대시보드 (기존) | `legacy/` | FastAPI 서버와 역할별 화면. Core API(실데이터)와 연결 |

## 화면 구성

- **왼쪽:** 설비 상태판(상태 필터 포함), 위험도 변화(현재 3시간 위험도, 증감, 권장 조치)
- **오른쪽:** 냉각 고장 위험 추이(3시간·12시간 위험도, 최근 12시간 그래프, 경보 확인), 최근 조치 기록
- **헤더:** 로그아웃·현재 계정, 데이터 기준 시각과 재생 막대(시험 구간 재생), 모델 정보 창(지금 쓰는 모델·경보 기준·성능 4개, 판정 규칙·학습 구성·모델 버전·롤백 표는 접힌 '상세 보기' 안), 화면 안내 다시 보기 **?** 단추, 해/달 테마 단추
- **테마:** 기본은 크림 올리브 밝은 화면입니다. 헤더(로그인 화면 포함)의 해/달 단추로 어둡게 바꿀 수 있고, 선택은 `localStorage`(`wafers.theme`)에 남아 새로고침·로그아웃 뒤에도 유지됩니다.
- **근거 보기:** 위험도를 누르면 산출 근거 창이 열립니다. 부위별 비중 막대 1줄, 위험을 높인 요인 상위 4개·낮춘 요인 상위 2개를 보여 주고 나머지는 접어 둡니다. 옆에 절면도가 추정 점검 부품을 강조합니다.
- **화면 안내 오버레이:** 로그인 뒤 처음 한 번 3단계 클릭형 안내가 뜹니다(현황 파악 → 원인과 대응 → 모델 정보와 화면 도구). 헤더의 **?** 단추로 언제든 다시 열 수 있고, '다시 보지 않기'는 `localStorage`(`wafers.guide.hide`)에 남습니다.
- **ⓘ 설명:** 카드 제목 옆 ⓘ 에 마우스를 올리거나 누르면 "이 숫자·색을 어떻게 읽나" 말풍선이 뜹니다.
- **설비 대기 구간:** 대기 중인 시간은 위험 추이 선을 끊어 빈칸으로 두고, 옅은 바탕·점선과 '대기 중' 문구로 표시합니다(범례 '설비 대기'는 대기 구간이 있을 때만).
- 로그인 직후에는 항상 상태 필터 **전체 설비·펼침**, 재생 막대 **맨 왼쪽(처음 시점)·정지**로 시작합니다.

### 서버 응답이 비거나 실패할 때

| 상황 | 화면 |
|---|---|
| 서버에 닿지 않거나 장비 목록이 오류·빈 응답 | 예시 데이터로 열고 위에 알림 띠를 띄웁니다(띠에는 사용자용 문장만, 주소·경로 같은 원인은 브라우저 콘솔에). 띠를 닫아도 헤더에 경고색 **● 예시 데이터** 배지가 남습니다(서버 데이터면 '서버 데이터'). |
| 장비 1대의 추이(`/api/tools/{id}/predictions`)만 실패 | 경보·현재값은 그대로 보이고, 차트 가운데에 '추이 데이터를 불러오지 못했습니다 · 현재값만 표시'가 뜹니다. |
| 경보 발령 시각·유지 종료 시각이 비었거나 날짜가 아님 | 시각만 빼고 표시합니다('경보 발령', '경보 유지 중'). 화면 그리기는 멈추지 않습니다. |
| 장비 번호가 없는 행 | 그 행만 빼고 서버 데이터를 유지하며, 제외한 건수를 알립니다. |
| 서버 경보 기준값이 없음 | 기준선을 그리지 않고 판정 상태에 '기준값 없음'을 표시합니다(예시 기준값으로 판정하지 않음). |
| 모델 정보 창의 성능 값 일부가 없음 | 값이 없는 성능 카드는 숨깁니다(모두 없으면 '얼마나 잘 맞나요' 묶음을 숨김). 모델 목록 경로가 없으면 상세 보기의 버전 표도 숨깁니다. |

## 실행 방법

| 방법 | 하는 일 | 데이터 |
|---|---|---|
| `proxy\start_board.bat` 더블클릭 | 읽기 전용 중계(`127.0.0.1:8001`)를 켜고 로그인 화면을 엶. **평소에는 이것만 실행** | 메인 API 서버 (읽기만) |
| `run_local.bat` → `proxy\start_local_board.bat` | DB 저장소의 `run_local.bat`으로 로컬 시험 API(`127.0.0.1:8100`)를 먼저 켠 뒤, 그 주소로 로그인 화면을 엶 | 로컬 시험 API |
| 로그인 화면 주소 끝에 `?api=off` | 서버를 부르지 않는 예시 모드 | 화면 안 예시 데이터 |

- 로그인 화면에서 역할(운영팀·설비팀)을 고르면 현황 화면으로 이동합니다. 지금은 예시 로그인이라 비밀번호를 확인하지 않습니다.
- 코드를 바꾼 뒤에는 **Ctrl + F5**로 새로 고침합니다.
- 중계를 끄려면 **WAFERS 중계** 창에서 `Ctrl + C`를 누르거나 창을 닫습니다.
- 서버에 닿지 않으면 화면 위에 알림이 뜨고 예시 데이터로 열립니다. 헤더의 경고색 **● 예시 데이터** 배지로 구분합니다.
- 주소 옵션: `?api_base=<주소>`는 이번에만 다른 API 주소를, `?replay=<분>`은 재생 시점을 정해서 엽니다. 로그인 화면에 붙이면 현황 화면까지 넘어갑니다.
- 화면이 `file://`로 열려 메인 서버를 직접 부르면 CORS로 막히므로, 이 PC의 읽기 전용 중계를 거칩니다. 자세한 내용은 [중계 README](proxy/README.md)를 보세요.

기존 실행 대시보드는 Core API를 먼저 켠 뒤 `legacy` 폴더에서 `python -m pip install -r requirements.txt`, `python preview.py`로 실행하고 `http://127.0.0.1:8774/login`으로 접속합니다. 데이터 적재는 [실데이터 연동 인수인계](docs/HANDOVER.md)를 보세요.

## 폴더 구조

```text
wafers-dashboard-live-data/
├── dashboard/            # 2안 화면 (최종)
│   ├── login.html        # 로그인 (시작 화면)
│   ├── index.html        # 현황 화면 (마크업만)
│   ├── css/              # 화면 스타일 (layout → board → detail → evidence-panel → responsive, 그 뒤 절면도 → 모델 버전 표 → 모델 정보 창 → 안내 오버레이 → ⓘ 말풍선)
│   ├── js/               # 화면 스크립트 (theme, api-adapter, replay-bar, board-data, model-catalog, model-info, evidence, history, chart, bootstrap, mlops-panel, guide-overlay, help-texts·help-tips 등)
│   └── assets/           # 근거 창에서 쓰는 절면도 v3 (ion-mill-v3.html)
├── proxy/                # 읽기 전용 중계와 실행 파일 (start_board.bat, start_local_board.bat, run_proxy.bat)
├── deploy/               # EC2 배포용 Nginx 설정 (nginx.conf.template, 환경변수 채움)
├── docker-compose.yml    # EC2 배포: Nginx 컨테이너로 dashboard/ 제공, /api/·/health는 core로 전달
├── .github/workflows/    # CI(ci.yml), main 머지 시 EC2 자동 배포(deploy.yml), GitHub Pages 체험판 배포(pages.yml)
├── legacy/               # 기존 실행 대시보드 (FastAPI, python preview.py)
│   └── unused/           # 지금은 쓰지 않는 예전 파일 보관
├── docs/                 # 상세 문서, DB 명세, API 예시 (api/)
├── data/demo/            # 기존 대시보드 데모 데이터 (demo_fleet.json)
├── mockups/              # 화면 시안·안내 자료
│   ├── login-guide/      # 기능 안내 캡처와 생성 스크립트
│   ├── overlay/          # 화면 위 안내(오버레이) 시안, 단계별 캡처(steps/)와 생성 스크립트
│   ├── quickguide/       # 퀵가이드 팝업 시안과 알람 확인 장면(gif·mp4)
│   ├── tooltips/         # ⓘ 설명 말풍선 시안, 문구 후보(기능별_설명_문구_후보.md), 캡처 스크립트
│   └── model-popup/      # 모델 정보 창 간소화 시안과 점검 캡처(check/)·스크립트
└── standby-gap-mockup.png  # 설비 대기 구간 그래프 공백 처리 시안 이미지
```

`_backup/`·`dashboard/_backup/`(수정 전 백업), `legacy/removed-cards/`(화면에서 뺀 카드 보관), `team-workspace/`(개인 작업 공간)는 `.gitignore` 대상이라 로컬에만 있습니다.

## 주요 설정

| 설정 | 위치 |
|---|---|
| 화면이 읽는 API 주소 (기본: 이 PC의 중계 `http://127.0.0.1:8001`), 대기 시간 | `dashboard/js/api-adapter.js`의 `DEFAULT_API_BASE` |
| 중계 포트·메인 서버·허용 경로 | `proxy/readonly_proxy.py`의 `DEFAULT_PORT`, `DEFAULT_UPSTREAM`, `ALLOWED_PREFIXES` |
| 재생 속도 단계 | `dashboard/js/replay-bar.js`의 `SPEEDS`, `DEFAULT_SPEED` |
| 예시 데이터 | `dashboard/js/board-data.js` |
| 모델 정보 창의 버전별 성능·구성 고정값 | `dashboard/js/model-catalog.js`의 `MODEL_CATALOG` |
| ⓘ 말풍선 문구 / 붙일 위치 | `dashboard/js/help-texts.js` / `dashboard/js/help-tips.js`의 `PLACES` |
| 화면 안내 오버레이 단계·문구 | `dashboard/js/guide-overlay.js` |
| 테마 기본값·저장 키 / 밝은 테마 색 | `dashboard/js/theme.js` / `dashboard/css/layout.css`의 `html[data-theme="light"]` |

## 쓰기 허용 범위 (팀 내부 접근 전제)

- **배포 Nginx(`deploy/nginx.conf.template`)는 `/api/` 로 GET·POST·PUT·DELETE 를 전달합니다** (PATCH 등 그 밖은 403). 지금은 팀원만 접근하기 때문이며, **외부 공개 전에는 `limit_except` 를 GET 으로 되돌려 다시 잠가야 합니다.**
- 화면의 쓰기(`api-adapter.js` 의 `canWrite`)는 배포 화면과 같은 출처, 또는 로컬 시험 API(8100)일 때만 보냅니다. 이 PC의 읽기 전용 중계(:8001)는 계속 GET만 전달하고 그 밖은 405로 거부합니다.
- 경보 확인·조치 기록은 아직 이 브라우저(`localStorage`)에만 저장됩니다.
- **모델 버전 전환·롤백(모델 정보 창 › 상세):** `POST /api/v1/models/{버전}/activate` 로 DB 교대 기록(model_deployments)을 바꿉니다.
  - 지금 재생 시각의 다음 순간부터 적용되고, 그 이전 그래프·경보는 그대로 남습니다. 학습 시점 이전(미래 모델)인 설비는 건너뜁니다.
  - 승격 판정을 통과하지 못한 버전은 **사유를 입력한 강제 전환**만 됩니다(감사 이력 model_events 에 기록).
  - 이중 잠금: core 에 `MLOPS_CONTROL_ENABLED=true` 가 있어야 하고, 토큰(`MLOPS_CONTROL_TOKEN`)은 **Nginx 가 서버 환경변수로 붙입니다** (대시보드 `.env` 의 값 = core 의 값). 브라우저·화면 코드에는 토큰이 없습니다.
  - 그래프는 모델이 바뀐 지점에 세로 점선과 "v1.1 수동 전환" 같은 라벨을 표시하고, 기준선도 구간마다 그 버전의 값으로 그립니다. 전환은 재생 시각의 **다음 순간부터**라 전환 직후 화면은 그대로이고, 재생을 진행하면 전환 지점이 나타납니다.

## 알려진 제한과 팀 연락 필요 사항

- **로그인:** 예시 로그인입니다. 인증 API가 필요합니다.
- **저장:** 경보 확인·조치 기록은 이 브라우저에만 남습니다. 저장 API가 필요합니다.
- **작업지시·결재, 센서 추이:** 서버 API가 없어 화면에서 뺐습니다(다음 조치 카드 숨김, 센서 카드 보류).
- **모델 정보 창:** 지금 쓰는 버전은 서버 모델 목록(`GET /api/v1/models`의 `active_version`)을 먼저 따르고, 그 경로가 없는 서버면 예측 응답·`/api/tools`의 버전 이름, 그다음 기준값(`thr_p1`·`thr_p2`)으로 판별합니다. 성능은 서버 목록 값(`metrics['20_tools']`)을 쓰고, 없으면 `model-catalog.js`의 버전별 고정값을 씁니다. 고정값이 있는 버전은 `cooling_3h12h_v1.0`(3시간·12시간, 운영 기준)입니다.
- **운영 기준값:** `cooling_3h12h_v1.0`의 `thr_p1=0.081336`(8.1%), `thr_p2=0.127950`(12.8%)입니다. 성능 고정값의 출처는 wafers-core `outputs/eval.json`입니다(`model-catalog.js` 주석 참고).
- **예측 구간 문구:** 화면 문구는 3시간·12시간 기준으로 고정입니다(wafers-core 가 3h·12h 모델만 지원).
- **CORS:** 메인 서버가 CORS를 허용하지 않아 이 PC의 중계로 우회합니다.
- **core API(8000) 외부 노출:** core API 는 인증이 없습니다([인수인계](docs/HANDOVER.md) §6). 8000 포트가 외부에 열려 있지 않은지 서버팀이 보안 그룹을 확인해야 합니다.
- **CI:** PR 검사(`ci.yml`)는 compose·Nginx·JS 문법과 Nginx 스모크만 합니다. 화면 기능 테스트는 아직 없습니다.

로그인·저장·작업지시 항목은 DB팀 작업이 필요합니다. 필요한 필드와 API는 [대시보드·DB CRUD 명세](docs/대시보드·DB%20CRUD%20명세.md)를 보세요.

## 문서

| 문서 | 내용 |
|---|---|
| [중계 README](proxy/README.md) | 읽기 전용 중계 상세 |
| [2안 설계 조사](docs/dashboard-design-research.md) | 설계 조사, API·ERD 대조 |
| [대시보드·DB CRUD 명세](docs/대시보드·DB%20CRUD%20명세.md), [api/](docs/api/) | 화면별 필드 명세와 JSON 응답 예시 |
| [실데이터 연동 인수인계](docs/HANDOVER.md) | Core 데이터 적재, 모델 목록(`/api/v1/models`) 응답 모양 |
