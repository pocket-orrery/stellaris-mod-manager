; Custom NSIS hooks for electron-builder (picked up automatically from build/installer.nsh).
;
; Since v0.4.1 the installer build keeps its data in %APPDATA%\Stellaris Mod Manager, because
; the uninstaller (which also runs during every update) deletes the whole install folder.
; Older versions kept data in <install folder>\data. customInit runs before the old version is
; uninstalled, so copy that data to the new location first (never overwriting existing data).
!macro customInit
  ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${if} $0 != ""
  ${andIf} ${FileExists} "$0\data\data.json"
    ${IfNot} ${FileExists} "$APPDATA\Stellaris Mod Manager\data.json"
      CreateDirectory "$APPDATA\Stellaris Mod Manager"
      CopyFiles /SILENT "$0\data\*" "$APPDATA\Stellaris Mod Manager"
    ${endif}
  ${endif}
!macroend
