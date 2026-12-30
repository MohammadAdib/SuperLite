; Offers SuperLite under "Open with", for every file, and lets it be picked in Settings > Default apps.
; Nothing is taken over: files keep opening in whatever opens them now.
!include "${BUILD_RESOURCES_DIR}\extensions.nsh"

!macro addExtension EXT
  WriteRegStr SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "SuperLite.File" ""
  WriteRegStr SHCTX "Software\SuperLite\Capabilities\FileAssociations" ".${EXT}" "SuperLite.File"
!macroend
!macro removeExtension EXT
  DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "SuperLite.File"
!macroend

!macro customInstall
  WriteRegStr SHCTX "Software\Classes\SuperLite.File" "" "Text file"
  WriteRegStr SHCTX "Software\Classes\SuperLite.File\DefaultIcon" "" "$INSTDIR\resources\file.ico"
  WriteRegStr SHCTX "Software\Classes\SuperLite.File\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}" "FriendlyAppName" "SuperLite"
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\DefaultIcon" "" "$INSTDIR\resources\file.ico"
  WriteRegStr SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  ; Every other file, whatever its extension
  WriteRegStr SHCTX "Software\Classes\*\OpenWithList\${APP_EXECUTABLE_FILENAME}" "" ""
  WriteRegStr SHCTX "Software\SuperLite\Capabilities" "ApplicationName" "SuperLite"
  WriteRegStr SHCTX "Software\SuperLite\Capabilities" "ApplicationDescription" "A super lightweight text and code editor"
  WriteRegStr SHCTX "Software\RegisteredApplications" "SuperLite" "Software\SuperLite\Capabilities"
  !insertmacro forEachExtension addExtension
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  !insertmacro forEachExtension removeExtension
  DeleteRegKey SHCTX "Software\Classes\SuperLite.File"
  DeleteRegKey SHCTX "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
  DeleteRegKey SHCTX "Software\Classes\*\OpenWithList\${APP_EXECUTABLE_FILENAME}"
  DeleteRegValue SHCTX "Software\RegisteredApplications" "SuperLite"
  DeleteRegKey SHCTX "Software\SuperLite"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
