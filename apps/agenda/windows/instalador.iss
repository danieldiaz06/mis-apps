; Instalador de Agenda para Windows (Inno Setup 6). Lo compila GitHub Actions:
;   iscc /DVersion=1.0.0 /DOrigen=<carpeta Release> /DSalida=<carpeta> instalador.iss
; Se instala solo para tu usuario (sin permisos de administrador). Tus datos no están
; en la carpeta del programa, así que actualizar o desinstalar no los borra.

#ifndef Version
  #define Version "1.0.0"
#endif
#ifndef Origen
  #define Origen "..\build\windows\x64\runner\Release"
#endif
#ifndef Salida
  #define Salida "..\build\instalador"
#endif

[Setup]
AppId={{4BB95FE8-E56C-4A9B-9023-60EF7E55EDBE}
AppName=Agenda
AppVersion={#Version}
AppVerName=Agenda {#Version}
AppPublisher=danieldiaz06
DefaultDirName={localappdata}\Programs\Agenda
DefaultGroupName=Agenda
DisableProgramGroupPage=yes
DisableDirPage=yes
DisableReadyPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#Salida}
OutputBaseFilename=Agenda-Setup
SetupIconFile=runner\resources\app_icon.ico
UninstallDisplayIcon={app}\Agenda.exe
UninstallDisplayName=Agenda
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "escritorio"; Description: "Crear un acceso directo en el escritorio"; GroupDescription: "Accesos directos:"

[Files]
Source: "{#Origen}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[InstallDelete]
; Quita restos de la versión anterior (p. ej. librerías que ya no se usan).
Type: filesandordirs; Name: "{app}\data"

[Icons]
Name: "{autoprograms}\Agenda"; Filename: "{app}\Agenda.exe"
Name: "{autodesktop}\Agenda"; Filename: "{app}\Agenda.exe"; Tasks: escritorio

[Run]
; Windows guarda los iconos en caché: así la barra de tareas y el escritorio enseñan el nuevo.
Filename: "{sys}\ie4uinit.exe"; Parameters: "-show"; Flags: runhidden waituntilterminated skipifdoesntexist
Filename: "{app}\Agenda.exe"; Description: "Abrir Agenda"; Flags: nowait postinstall skipifsilent
