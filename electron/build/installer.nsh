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
!macroend

!macro customUnInstall
  DeleteRegKey SHCTX "Software\Classes\SuperLite.File"
  DeleteRegKey SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
  DeleteRegValue SHCTX "Software\RegisteredApplications" "SuperLite"
  DeleteRegKey SHCTX "Software\SuperLite"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ${ifNot} ${isUpdated}
    RMDir /r "$LOCALAPPDATA\superlite-desktop-updater" ; the copy of the installer that updates are built from
  ${endIf}
!macroend
