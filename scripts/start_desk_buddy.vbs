' Kindle Desk Buddy - Silent Launcher (zero console window)
' Starts `node server.js` detached only if TCP port 3000 is not already listening.

Option Explicit

Const PORT = 3000

Dim fso, shell
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

Dim scriptDir, projectDir, serverScript
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
projectDir = fso.GetParentFolderName(scriptDir)
serverScript = fso.BuildPath(projectDir, "server.js")

If Not fso.FileExists(serverScript) Then
    WScript.Quit 1
End If

' Check if port 3000 is already LISTENING (TCP IPv4 or IPv6) so we never spawn duplicates.
' Window style 0 hides cmd.exe completely; trailing space after port avoids matching e.g. 30000.
Dim checkCmd, checkExit
checkCmd = "cmd.exe /c netstat -ano | findstr /R /C:""TCP.*:" & PORT & " .*LISTENING"" >nul 2>&1"
checkExit = shell.Run(checkCmd, 0, True)

' Resolve node.exe path (prefer standard Program Files install, fallback to PATH).
Dim nodeExe
nodeExe = shell.ExpandEnvironmentStrings("%ProgramFiles%\nodejs\node.exe")
If Not fso.FileExists(nodeExe) Then
    nodeExe = "node"
End If

shell.CurrentDirectory = projectDir

If checkExit <> 0 Then
    ' Launch node server.js silently with no console window and do not wait.
    Dim launchCmd
    launchCmd = """" & nodeExe & """ """ & serverScript & """"
    shell.Run launchCmd, 0, False
End If

' Optionally start cloud\laptop_sync.js silently when CLOUD_WORKER_URL=https:// is set in .env.
Dim envFile, syncScript
envFile = fso.BuildPath(projectDir, ".env")
syncScript = fso.BuildPath(projectDir, "cloud\laptop_sync.js")

If fso.FileExists(envFile) And fso.FileExists(syncScript) Then
    Dim hasCloudUrl
    hasCloudUrl = False
    On Error Resume Next
    Dim ts, content
    Set ts = fso.OpenTextFile(envFile, 1, False)
    If Err.Number = 0 Then
        content = ts.ReadAll
        ts.Close
        If InStr(1, content, "CLOUD_WORKER_URL=https://", 1) > 0 Then
            hasCloudUrl = True
        End If
    End If
    On Error GoTo 0

    If hasCloudUrl Then
        Dim syncCheckCmd, syncCheckExit
        syncCheckCmd = "powershell.exe -NoProfile -WindowStyle Hidden -Command ""if (Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*laptop_sync.js*' }) { exit 0 } else { exit 1 }"""
        syncCheckExit = shell.Run(syncCheckCmd, 0, True)
        If syncCheckExit <> 0 Then
            Dim syncLaunchCmd
            syncLaunchCmd = """" & nodeExe & """ """ & syncScript & """"
            shell.Run syncLaunchCmd, 0, False
        End If
    End If
End If

WScript.Quit 0
