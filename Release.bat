@echo off
REM Maintainer: one-command release. Usage: Release.bat patch|minor|major [--dry-run]
cd /d "%~dp0"
python tools\release.py %*
pause
