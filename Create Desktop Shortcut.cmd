@echo off
setlocal
pushd "%~dp0" || exit /b 1
set "CHESSLENS_HOME=%CD%"
if not exist "node_modules\electron\dist\electron.exe" (
  echo Open ChessLens.cmd once to set up the app, then try again.
  goto problem
)
powershell.exe -NoProfile -NonInteractive -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$folder=$env:CHESSLENS_HOME;" ^
  "$desktop=[Environment]::GetFolderPath('DesktopDirectory');" ^
  "$path=Join-Path $desktop 'ChessLens.lnk';" ^
  "if(Test-Path -LiteralPath $path){throw 'A ChessLens shortcut already exists. Rename it first if you want to replace it.'};" ^
  "$shell=New-Object -ComObject WScript.Shell;" ^
  "$link=$shell.CreateShortcut($path);" ^
  "$link.TargetPath=Join-Path $folder 'node_modules\electron\dist\electron.exe';" ^
  "$link.WorkingDirectory=$folder;" ^
  "$link.Arguments='.';" ^
  "$link.Description='ChessLens - live chess viewer';" ^
  "$link.Save(); if(!(Test-Path -LiteralPath $path)){throw 'Could not save shortcut.'}"
if errorlevel 1 goto problem
popd
exit /b 0
:problem
popd
pause
exit /b 1
