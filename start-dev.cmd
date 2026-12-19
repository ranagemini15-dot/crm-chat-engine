@echo off
title CRMChatEngineBroadcast Launcher
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-dev.ps1" %*
if errorlevel 1 (
    echo.
    echo Launcher berhenti dengan error. Tekan tombol apa saja untuk menutup...
    pause >nul
) else (
    echo.
    echo Selesai. Jendela launcher akan tertutup dalam 4 detik...
    timeout /t 4 >nul
)