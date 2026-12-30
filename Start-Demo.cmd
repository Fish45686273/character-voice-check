@echo off
setlocal
pushd "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
  py -3 -I offline.py --open
) else (
  python -I offline.py --open
)
if errorlevel 1 (
  echo Demo requires Python 3.11 or newer. No software was installed.
  pause
)
popd
endlocal
