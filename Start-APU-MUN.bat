@echo off
cd /d "%~dp0"
echo Starting Asia Pacific University MUN Club Tracker on http://127.0.0.1:4173/ ...
start "" "http://127.0.0.1:4173/"
node scripts/serve.mjs
pause
