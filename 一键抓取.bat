@echo off
chcp 65001 >nul
title 护理专升本雷达 - 一键抓取
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\local-run.ps1" %*
echo.
pause
