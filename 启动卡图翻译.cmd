@echo off
powershell.exe -NoProfile -File "%~dp0ops\windows\Start-CardVision.ps1"
if errorlevel 1 pause
