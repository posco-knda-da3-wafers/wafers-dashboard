@echo off
REM 2안 대시보드를 로컬 시험 API(wafers-core run_local.bat, http://127.0.0.1:8100)로 연다.
REM 운영 서버·중계(8001)는 쓰지 않는다. 정비 기록 추가(POST) 함수는 코드에 남아 있지만 지금 화면은 부르지 않아, 이 실행으로 저장되는 것은 없다.
REM 먼저 C:\DB\wafers-core\run_local.bat 을 켜 두고, 이 파일을 더블클릭한다.
chcp 65001 >nul
setlocal
cd /d "%~dp0"
set API=http://127.0.0.1:8100

REM 1) 로컬 API 가 켜져 있는지 확인
curl -s -o nul -m 2 %API%/health
if errorlevel 1 (
  echo 로컬 API^(%API%^)에 연결하지 못했습니다. C:\DB\wafers-core\run_local.bat 을 먼저 실행하세요.
  pause
  exit /b 1
)

REM 2) 로그인 화면 주소에 ?api_base= 를 붙여 연다.
REM    기본 브라우저로 여는 방식(start "" 파일)은 파일 주소의 ?... 를 버리므로 브라우저를 직접 지정한다.
for %%I in ("%~dp0..\dashboard\login.html") do set PAGE=%%~fI
set PAGE=%PAGE:\=/%
set URL=file:///%PAGE%?api_base=%API%
where msedge >nul 2>nul && (start "" msedge "%URL%" & goto :opened)
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" "%URL%" & goto :opened)
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" "%URL%" & goto :opened)
echo 브라우저를 찾지 못했습니다. 아래 주소를 브라우저 주소창에 붙여 넣으세요.
echo %URL%
pause
exit /b 1

:opened
echo 로컬 API 로 2안 화면을 열었습니다: %URL%
echo 화면 위 출처 표시에 "서버 데이터 · %API%" 가 보이면 로컬 시험 데이터입니다.
timeout /t 5 >nul
