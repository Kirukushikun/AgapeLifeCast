' Double-click this to stop Lifecast's background server and worker.
Set WshShell = CreateObject("WScript.Shell")
WshShell.Run "cmd /c """"C:\laragon\www\agape-lifecast\lifecast-stop.cmd""""", 0, False
