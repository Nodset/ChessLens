Unicode true
RequestExecutionLevel user
!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
Var UpdateMode
Name "NinthFile"
OutFile "../dist/NinthFile-Setup-${VERSION}-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\NinthFile"
SetCompressor zlib
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "NinthFile"
VIAddVersionKey "FileDescription" "NinthFile Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "CompanyName" "Liseth Solutions"
VIAddVersionKey "LegalCopyright" "Liseth Solutions"
!define MUI_ICON "../assets/ninthfile.ico"
!define MUI_UNICON "../assets/ninthfile.ico"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\NinthFile"
!define MUI_WELCOMEPAGE_TEXT "Install NinthFile for your Windows account. Close any running copy first.$\r$\n$\r$\nStockfish is a separate download. Choose its executable in NinthFile to enable analysis."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "../LICENSE"
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\NinthFile.exe"
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Create a desktop shortcut"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION DesktopShortcut
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  ; Only restart for an explicit in-app update. Wait for Electron to leave
  ; the installed files before attempting to replace them.
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/NinthFileUpdatePID=" $1
  ${IfNot} ${Errors}
    StrCpy $UpdateMode "yes"
    System::Call 'kernel32::OpenProcess(i 0x100000, i 0, i r1) p.r2'
    ${If} $2 != 0
      System::Call 'kernel32::WaitForSingleObject(p r2, i 30000) i.r3'
      System::Call 'kernel32::CloseHandle(p r2)'
      ${If} $3 != 0
        MessageBox MB_ICONSTOP "Close NinthFile and try the update again."
        Abort
      ${EndIf}
    ${EndIf}
    Sleep 800
  ${EndIf}
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "NinthFile requires 64-bit Windows."
    Abort
  ${EndIf}
FunctionEnd

Function .onInstSuccess
  ${If} $UpdateMode == "yes"
    Exec '"$INSTDIR\NinthFile.exe"'
  ${EndIf}
FunctionEnd

Function DesktopShortcut
  IfFileExists "$DESKTOP\NinthFile.lnk" done
  CreateShortcut "$DESKTOP\NinthFile.lnk" "$INSTDIR\NinthFile.exe"
  FileOpen $0 "$INSTDIR\desktop-created" w
  FileClose $0
  done:
FunctionEnd

Section
  SetOutPath "$INSTDIR"
  File /r "../dist/runtime/*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\NinthFile.lnk" "$INSTDIR\NinthFile.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "NinthFile"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "Publisher" "Liseth Solutions"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\NinthFile.exe"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  IfFileExists "$INSTDIR\desktop-created" 0 +3
  Delete "$DESKTOP\NinthFile.lnk"
  Delete "$INSTDIR\desktop-created"
  Delete "$SMPROGRAMS\NinthFile.lnk"
  DeleteRegKey HKCU "${KEY}"
  !include "../dist/remove.nsh"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
