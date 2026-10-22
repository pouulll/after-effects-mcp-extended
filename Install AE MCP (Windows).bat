@echo off
REM Double-clickable installer for the After Effects MCP server (Windows)
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo Node.js is not installed. Please install it from https://nodejs.org (LTS) and run this again.
  pause
  exit /b 1
)

node setup.js
echo.
pause
