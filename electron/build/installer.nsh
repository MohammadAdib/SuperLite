; Offers SuperLite under "Open with" and in Settings > Default apps. Files keep opening in whatever opens them now.
; Don't add it to each extension's OpenWithProgids, the usual way: until you've picked a default for a type, a new
; entry there makes Windows ask what to open it with, so double-clicking a .bat or .reg would no longer run it.
!include "${BUILD_RESOURCES_DIR}\extensions.nsh"

!macro addExtension EXT
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".${EXT}" ""
  WriteRegStr SHCTX "Software\SuperLite\Capabilities\FileAssociations" ".${EXT}" "SuperLite.File"
!macroend

!macro customInstall
  WriteRegStr SHCTX "Software\Classes\SuperLite.File" "" "Text file"
  WriteRegStr SHCTX "Software\Classes\SuperLite.File\DefaultIcon" "" "$INSTDIR\resources\file.ico"
  WriteRegStr SHCTX "Software\Classes\SuperLite.File\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}" "FriendlyAppName" "SuperLite"
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\DefaultIcon" "" "$INSTDIR\resources\file.ico"
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  WriteRegStr SHCTX "Software\SuperLite\Capabilities" "ApplicationName" "SuperLite"
  WriteRegStr SHCTX "Software\SuperLite\Capabilities" "ApplicationDescription" "A super lightweight text and code editor"
  WriteRegStr SHCTX "Software\RegisteredApplications" "SuperLite" "Software\SuperLite\Capabilities"
  !insertmacro forEachExtension addExtension
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'

  ; File Explorer previews (windows-thumbnails/). They have an entry of their own in Settings > Apps, and once
  ; they've been removed there, updates don't bring them back.
  Push $0
  ReadRegStr $0 SHCTX "Software\SuperLite" "Previews"
  ${if} $0 == ""
    StrCpy $0 "new"
  ${else}
    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SuperLiteThumbnails" "DisplayName"
  ${endIf}
  ${if} $0 != ""
    ExecWait '"$INSTDIR\resources\thumbnails\SuperLite-Thumbnails-Setup.exe" /quiet'
    WriteRegStr SHCTX "Software\SuperLite" "Previews" "installed"
  ${endIf}
  Pop $0
!macroend

; Also runs before an update, which then puts everything back
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ${if} ${fileExists} "$LOCALAPPDATA\Programs\SuperLite Thumbnails\uninstall.exe"
      ExecWait '"$LOCALAPPDATA\Programs\SuperLite Thumbnails\uninstall.exe" /uninstall /quiet'
    ${endIf}
    DeleteRegKey SHCTX "Software\Classes\SuperLite.File"
    DeleteRegKey SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
    DeleteRegValue SHCTX "Software\RegisteredApplications" "SuperLite"
    DeleteRegKey SHCTX "Software\SuperLite"
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
    RMDir /r "$LOCALAPPDATA\superlite-desktop-updater" ; the copy of the installer that updates are built from
  ${endIf}
!macroend

