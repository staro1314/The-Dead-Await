@echo off
cd /d "%~dp0"
title Long Night Caravan - Start

echo.
echo   ========================================
echo      Long Night Caravan  -  START
echo   ========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo   [ERROR] Node.js not found. Please install Node.js first.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo   First run: installing dependencies, please wait...
  echo.
  call npm install
  if errorlevel 1 (
    echo   [ERROR] Dependency installation failed. Check your network and retry.
    echo.
    pause
    exit /b 1
  )
)

echo   Starting game server...
echo   Browser will open automatically. If not, visit http://127.0.0.1:5175/
echo.
echo   Keep this window open while playing. Closing it stops the server.
echo   ----------------------------------------
echo.

start /min cmd /c "ping -n 4 127.0.0.1 >nul & start http://127.0.0.1:5175/"

call npm run dev

echo.
echo   Server stopped.
pause
