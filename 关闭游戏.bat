@echo off
cd /d "%~dp0"
title Long Night Caravan - Stop

echo.
echo   ========================================
echo      Long Night Caravan  -  STOP
echo   ========================================
echo.

echo   Closing game server...
echo.

set "found=0"
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":5175" ^| findstr "LISTENING"') do (
  echo   Killing process PID %%a
  taskkill /PID %%a /F >nul 2>&1
  set "found=1"
)

if "%found%"=="1" (
  echo.
  echo   Server stopped.
) else (
  echo.
  echo   No running game server found on port 5175.
)

echo.
ping -n 3 127.0.0.1 >nul
