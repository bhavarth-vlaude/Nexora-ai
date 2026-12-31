@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org then run this again. & pause & exit /b 1)
if not exist .env.local (
  copy .env.example .env.local >nul
  echo Paste your keys into the file that opens, save it and close Notepad. Leave it empty for demo mode.
  notepad .env.local
)
start "" cmd /c "timeout /t 2 >nul & start http://localhost:3000"
node server.js
pause
