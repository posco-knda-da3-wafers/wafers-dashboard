# WAFERS 설비 운영 대시보드

설비 모듈의 냉각 고장 위험도를 보여 주고, 경보 확인부터 조치 기록까지 한 화면에서 이어 주는 대시보드입니다. 모델·DB·API는 [wafers-core](https://github.com/posco-knda-da3-wafers/wafers-core)에 있습니다.

**[온라인 체험판](https://posco-knda-da3-wafers.github.io/wafers-dashboard/login.html)**: 서버 없이 48시간 구간을 재생합니다. 로그인 화면에서 `운영으로 로그인` 또는 `설비로 로그인`을 누르세요.

| 하고 싶은 일 | 볼 곳 |
|---|---|
| 내 PC에서 화면 띄우기 | [실행](#실행) |
| 코드 고치고 올리기 | [수정할 때](#수정할-때) · [체험판 배포](#체험판-배포) |
| 화면이 이상할 때 | [문제 해결](#문제-해결) |
| 아직 안 되는 기능 확인 | [현재 제한](#현재-제한) |

> **먼저 알아 둘 것**
> - **팀 서버(EC2)는 2026년 12월 30일경 폐쇄할 예정입니다.** 이 문서는 서버 없이도 쓸 수 있는 온라인 체험판과 내 PC 실행을 기준으로 안내합니다.
> - 최종 화면은 `dashboard/`입니다. `legacy/`는 예전 버전이라 새 작업에 쓰지 않습니다.
> - 화면에서 남긴 경보 확인과 조치 기록은 **그 브라우저에만** 저장됩니다.

## 실행

Python 3이 필요합니다.

### A. 체험판을 내 PC에서 보기 (가장 간단)

```bash
cd dashboard
python -m http.server 8080
```

1. `http://localhost:8080/login.html`에서 `운영으로 로그인`을 누릅니다.
2. 주소를 `http://localhost:8080/index.html?demo=replay`로 바꾸면 48시간 체험판이 열립니다.

`?demo=replay`는 로그인 화면에서 넘어가지 않으므로 로그인한 뒤에 붙입니다.

### B. 내 PC의 wafers-core로 보기

전체 기간 데이터나 API 연동을 확인할 때 씁니다.

1. wafers-core를 Docker로 켜고 데이터를 적재합니다([설정 문서](https://github.com/posco-knda-da3-wafers/wafers-core/blob/develop/docs/SETUP.md)). API는 `127.0.0.1:8000`에서 열립니다.
2. 중계가 내 PC를 바라보게 켭니다. `--upstream`을 빼면 폐쇄 예정인 팀 서버로 연결하므로 꼭 붙입니다.
   ```bash
   python proxy/readonly_proxy.py --upstream http://127.0.0.1:8000
   ```
3. 중계를 켜 둔 채 `dashboard/login.html`을 엽니다.

`proxy/`의 `start_board.bat`과 `run_proxy.bat`은 폐쇄 예정인 팀 서버로 연결합니다. 폐쇄 뒤에는 그대로 실행하지 않습니다. `start_local_board.bat`은 저장소에 없는 `run_local.bat`이 필요합니다.

### 주소 옵션

| 옵션 | 하는 일 | 로그인 화면에서 넘어감 |
|---|---|---|
| `?demo=replay` | 48시간 체험판 (http로 열어야 함) | 아니요 |
| `?api=off` | 서버를 부르지 않는 예시 데이터 (GitHub Pages에서는 무시) | 예 |
| `?api_base=<주소>` | 이번에만 다른 API 사용. 체험판은 꺼짐 | 예 |
| `?replay=<분>` | 재생 시작 시점 | 예 |
| `?module=<모듈>` | 처음 선택할 모듈 (예: `09M01`, 기본 `07M01`) | 예 |

## 화면 한눈에 보기

| 위치 | 내용 |
|---|---|
| 헤더 | 계정·로그아웃, 재생 막대, 데이터 출처와 기준 시각, 모델 정보, 테마, `?` 화면 안내 |
| 왼쪽 | 상태 필터, 모듈별 현황(20개 모듈), 위험도 요약과 권장 조치 |
| 오른쪽 | 3시간·12시간 위험 추이, 경보 확인, 최근 조치 기록 |
| `근거 보기` | 부위별 위험 비중, 주요 영향 요인, 점검 권장 위치 단면도 |
| `모델 정보` | 운영 모델, 경보 기준, 성능. 버전 표와 전환·롤백은 '상세 보기' 안 |

- **기준값:** 현재 모델 `cooling_3h12h_v1.0`은 3시간 8.1%, 12시간 12.8%입니다. 화면은 API나 체험판 데이터의 값을 씁니다.
- **시작 시점:** 체험판은 48시간 구간의 끝(2019.02.18 00:30 KST), wafers-core 데이터는 2019.03.08 01:10 KST에 멈춘 상태로 시작합니다.
- **대기 구간:** 설비가 쉬던 시간은 값이 없으므로 그래프 선을 끊어 표시합니다.

## 폴더 구조

```text
dashboard/              최종 화면 (빌드 없이 그대로 배포)
├── login.html, index.html
├── css/                영역별 스타일
├── js/                 기능별 스크립트
└── assets/             설비 단면도, 체험판 재생 데이터
proxy/                  내 PC의 API에 연결하는 읽기 전용 중계
deploy/, docker-compose.yml   팀 서버용 Nginx 배포 설정 (폐쇄 예정)
.github/workflows/      ci.yml(PR 검사), pages.yml(체험판), deploy.yml(팀 서버용, 폐쇄 예정)
docs/                   설계 조사, 필드 명세, 인수인계
mockups/                화면 시안과 안내 자료
legacy/, data/demo/     예전 대시보드와 데모 데이터
```

## 수정할 때

| 바꿀 것 | 파일 |
|---|---|
| API 주소, 재생 시작 시점 | `dashboard/js/api-adapter.js`의 `DEFAULT_API_BASE`, `START_AT` |
| 처음 선택할 모듈, 상태 이름, 예시 데이터 | `dashboard/js/board-data.js` |
| 위험 추이 그래프 | `dashboard/js/chart.js` |
| 예측 근거 / 단면도 | `dashboard/js/evidence.js` / `evidence-cutaway.js`, `assets/ion-mill-v3.html` |
| 조치 기록 / 경보 확인 | `dashboard/js/history.js` / `alarm-ack.js` |
| 재생 속도 | `dashboard/js/replay-bar.js`의 `SPEEDS` |
| 모델 정보 창 / 버전 전환 | `dashboard/js/model-info.js` / `mlops-panel.js` |
| 서버 값이 없을 때 쓰는 모델 성능 | `dashboard/js/model-catalog.js` |
| ⓘ 문구 / 화면 안내 | `dashboard/js/help-texts.js` / `guide-overlay.js` |
| 색과 테마 | `dashboard/css/layout.css`, `dashboard/js/theme.js` |
| 체험판 | `dashboard/js/static-replay.js`, `assets/demo-replay.json` |
| 중계의 대상 서버와 허용 경로 | `proxy/readonly_proxy.py` |

- JS는 모듈이 아닌 일반 스크립트라 **전역 이름을 공유합니다.** 최상위 이름이 겹치지 않게 하고 `index.html`의 로드 순서를 지킵니다.
- JS나 CSS를 고치면 `index.html`에서 그 파일의 `?v=` 번호도 바꿉니다. 안 바꾸면 이전 파일이 보일 수 있습니다.
- 화면 용어는 '모듈별 현황', '우선 점검', '예측 근거', '점검 권장 위치', '단면도', '포착률', '중복 경보 방지'로 통일합니다.

## 체험판 배포

- `main`에 `dashboard/` 변경이 반영되면 GitHub Pages 체험판이 자동으로 배포됩니다.
- 수동 배포는 Actions → Deploy GitHub Pages (Demo) → Run workflow에서 합니다.
- `develop`이나 `main`으로 PR을 열면 CI가 compose·Nginx·JS 문법과 Nginx 연결을 검사합니다.

### 팀 서버 배포 (폐쇄 예정)

서버를 닫기 전까지는 `main`에 `dashboard/`·`deploy/`·`docker-compose.yml`·`deploy.yml` 변경이 반영되면 `deploy.yml`이 EC2에 자동 배포합니다. 폐쇄 뒤에는 접속할 서버가 없어 실패하므로 Actions에서 이 워크플로를 끕니다.

나중에 다른 서버에 올린다면 `deploy/nginx.conf.template`부터 점검합니다. 팀 내부 사용을 전제로 `/api/`의 쓰기 요청도 전달하는 설정이라, 외부에 공개하려면 GET만 허용하도록 바꿔야 합니다.

## 문제 해결

| 증상 | 확인할 것 |
|---|---|
| 헤더에 `예시 데이터`가 보임 | API에 연결되지 않은 상태입니다. 체험판을 보려면 로그인 후 주소에 `?demo=replay`를 붙입니다. |
| 중계를 켰는데 `/health`가 502 | 중계가 API에 닿지 못한 것입니다. wafers-core가 켜져 있는지, 중계를 `--upstream http://127.0.0.1:8000`으로 켰는지 확인합니다. |
| `8001 포트를 열 수 없습니다` | 중계가 이미 켜져 있을 수 있습니다. 기존 창을 닫고 다시 켭니다. |
| '추이 데이터를 불러오지 못했습니다' | 그 모듈의 추이 조회만 실패한 것입니다. 현재값과 경보는 그대로 유효합니다. |
| 고친 내용이 안 보임 | `Ctrl + F5`를 누르고 `?v=` 번호를 확인합니다. |
| 모델 전환 버튼이 꺼져 있음 | 체험판과 중계 연결에서는 조회만 되므로 정상입니다. 팀 서버 화면의 전환은 서버 DB를 실제로 바꿉니다. |

자세한 원인은 브라우저 개발자 도구의 콘솔에 남습니다.

## 현재 제한

서버를 폐쇄할 예정이라 아래 항목은 추가 개발 계획이 아니라 현재 상태의 기록입니다.

| 항목 | 지금 상태 | 이어서 개발한다면 |
|---|---|---|
| 로그인 | 예시 로그인. 비밀번호를 확인하지 않음 | 인증 API |
| 조치 기록 | API의 기록은 읽어 오지만 새 기록은 브라우저에만 저장 | core의 `/api/maintenance-logs` 저장·수정·삭제 API를 화면에 연결 |
| 경보 확인 | 브라우저에만 저장 | 경보 확인 저장 API |
| 작업지시·결재, 센서 추이 | 화면에서 뺌 | 서버 API |
| 체험판 | 48시간 구간만 재생, 조회 전용 | - |
| 테스트 | 문법과 연결 검사만 있음 | 화면 기능 테스트 |

**예전 대시보드(`legacy/`):** 작업지시(`/api/work-orders`)와 전체 추이(`/api/fleet/trend`) API가 현재 wafers-core에 없어, core에 연결해도 해당 기능은 동작하지 않습니다.

## 문서

| 문서 | 내용 |
|---|---|
| [중계 README](proxy/README.md) | 읽기 전용 중계 상세 (폐쇄 예정인 팀 서버 기준 설명 포함) |
| [대시보드·DB CRUD 명세](docs/대시보드·DB%20CRUD%20명세.md), [API 예시](docs/api/) | 화면별 필드와 JSON 예시 |
| [설계 조사](docs/dashboard-design-research.md) | 화면 설계 근거 (작성 당시 용어) |
| [인수인계](docs/HANDOVER.md) | `legacy/` 기준 기록. 실행·DB 적재 절차는 예전 구조라 wafers-core 문서를 따름 |
