@echo off
setlocal
pushd "%~dp0" || exit /b 1
set "exe=%CD%\node_modules\electron\dist\electron.exe"
if exist "%exe%" if exist "node_modules\@sigstore\verify\package.json" goto launch

echo Preparing NinthFile for the first launch...
where node.exe >nul 2>&1 || goto neednode
node.exe -e "process.exit((parseInt(process.versions.node)>=26 || (parseInt(process.versions.node)==24 && Number(process.versions.node.split('.')[1])>=15)) ? 0 : 1)" || goto neednode
call npm.cmd ci || goto failed
if not exist "%exe%" node.exe "node_modules\electron\install.js"
if not exist "%exe%" goto failed

:launch
start "" "%exe%" . || goto failed
popd
exit /b 0

:neednode
echo Install Node.js 24.15+ (24.x) or 26+ with npm from https://nodejs.org/ and try again.
goto problem

:failed
echo NinthFile could not start. Check your internet connection and the messages above.
:problem
popd
pause
exit /b 1
