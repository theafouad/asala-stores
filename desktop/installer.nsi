; ملف تثبيت ويندوز. بيتثبت لحساب المستخدم من غير صلاحيات مدير، وبيانات المحل في فولدر منفصل مابيلمسهوش.
Unicode true
!include MUI2.nsh
!include LogicLib.nsh
!include x64.nsh
!searchparse /file package.json `"version": "` VERSION `"`
!define NAME "Asala Stores"
!define EXE "Asala Stores.exe"
!define REG "Software\Microsoft\Windows\CurrentVersion\Uninstall\AsalaStores"
Name "أصالة لانجيري"
OutFile "dist\Asala-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\${NAME}"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ManifestDPIAware true
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${NAME}"
VIAddVersionKey "FileDescription" "Asala Stores Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Asala Lingerie"
!define MUI_ICON "build\icon.ico"
!define MUI_UNICON "build\icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Arabic"

; بيقفل البرنامج بهدوء (زي زرار ×) عشان ياخد نسخته الاحتياطية، ويستناه لحد دقيقة
!macro CloseApp un
Function ${un}CloseApp
  StrCpy $1 0
  ${Do}
    nsExec::ExecToStack 'cmd /c tasklist /FI "IMAGENAME eq ${EXE}" /NH | find /I "${EXE}"'
    Pop $0
    Pop $2
    ${If} $0 != "0"
      ${Break}
    ${EndIf}
    ${If} $1 == 0
      nsExec::Exec 'taskkill /IM "${EXE}"'
      Pop $2
    ${EndIf}
    ${If} $1 >= 60
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "البرنامج لسه مفتوح. اقفله ودوس إعادة المحاولة." /SD IDCANCEL IDRETRY +2
      Abort
      StrCpy $1 -1
    ${EndIf}
    IntOp $1 $1 + 1
    Sleep 1000
  ${Loop}
FunctionEnd
!macroend
!insertmacro CloseApp ""
!insertmacro CloseApp "un."

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "البرنامج محتاج ويندوز 64 بت."
    Abort
  ${EndIf}
FunctionEnd

Section
  Call CloseApp
  ; الإصدار القديم: ملفات البرنامج بس. البيانات في AppData\Roaming
  IfFileExists "$INSTDIR\${EXE}" 0 +2
  RMDir /r "$INSTDIR"
  SetOutPath "$INSTDIR"
  File /r "dist\win-unpacked\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortCut "$DESKTOP\أصالة.lnk" "$INSTDIR\${EXE}"
  CreateShortCut "$SMPROGRAMS\أصالة.lnk" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${REG}" "DisplayName" "أصالة لانجيري"
  WriteRegStr HKCU "${REG}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${REG}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${REG}" "Publisher" "Asala Lingerie"
  WriteRegStr HKCU "${REG}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${REG}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${REG}" "NoModify" 1
  WriteRegDWORD HKCU "${REG}" "NoRepair" 1
SectionEnd

Section Uninstall
  Call un.CloseApp
  IfFileExists "$INSTDIR\${EXE}" 0 +2
  RMDir /r "$INSTDIR"
  Delete "$DESKTOP\أصالة.lnk"
  Delete "$SMPROGRAMS\أصالة.lnk"
  DeleteRegKey HKCU "${REG}"
SectionEnd
