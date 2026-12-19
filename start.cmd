@echo off
cd /d "%~dp0"
if exist .tools\node\node.exe set "PATH=%~dp0.tools\node;%PATH%"
if not exist .env copy .env.example .env >nul
if not exist node_modules call npm install
if not exist dist call npm run build
node server\index.ts
pause
