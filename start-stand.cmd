@echo off
chcp 65001 >nul
node "%~dp0infra\stand.mjs" %*
set "EXIT_CODE=%ERRORLEVEL%"
echo %CMDCMDLINE% | find /i "/c" >nul
if not errorlevel 1 (
  echo.
  pause
)
exit /b %EXIT_CODE%
