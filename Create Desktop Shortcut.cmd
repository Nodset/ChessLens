@echo off
setlocal
pushd "%~dp0" || exit /b 1
set "exe=%CD%\node_modules\electron\dist\electron.exe"
if not exist "%exe%" (
  echo Open NinthFile.cmd once to set up the app, then try again.
  goto problem
)
start "" /wait "%exe%" . --create-shortcut
if errorlevel 1 goto problem
popd
exit /b 0
:problem
popd
pause
exit /b 1
