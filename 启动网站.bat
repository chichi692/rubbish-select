@echo off
cd /d "d:\Trae production\rubbish_select"
powershell -NoProfile -Command "if (-not (Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue)) { Start-Process -FilePath 'node' -ArgumentList 'node_modules/vite/bin/vite.js','--host','localhost','--port','5173' -WindowStyle Minimized -WorkingDirectory 'd:\Trae production\rubbish_select'; Start-Sleep -Seconds 4 }"
start "" "http://localhost:5173/"
