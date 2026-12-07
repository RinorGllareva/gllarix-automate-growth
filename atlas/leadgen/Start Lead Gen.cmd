@echo off
rem Double-click to start Gllarix Lead Gen for the Atlas "Get leads" button. Keep this window open (minimise it).
title Gllarix Lead Gen
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo First run: installing, this takes a minute...
  py -3 -m venv .venv || goto :fail
  ".venv\Scripts\python.exe" -m pip install -q -r requirements.txt || goto :fail
)
".venv\Scripts\python.exe" run_server.py
echo.
echo Lead Gen stopped.
pause
exit /b 0
:fail
echo Setup failed. Is Python installed? https://www.python.org/downloads/
pause
exit /b 1
