@echo off
chcp 65001 >nul
set PYTHONPATH=%~dp0src
where py >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    py -m buddhist_sanskrit_toolkit web
) else (
    python -m buddhist_sanskrit_toolkit web
)
pause
