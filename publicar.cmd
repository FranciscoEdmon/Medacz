@echo off
setlocal
cd /d "%~dp0"
call npx.cmd --yes vercel whoami >nul 2>&1
if errorlevel 1 (
  call npx.cmd --yes vercel login
  if errorlevel 1 exit /b 1
)
call npx.cmd --yes vercel link --scope mendacz --project medacz --yes
if errorlevel 1 exit /b 1
call npx.cmd --yes vercel deploy --prod --yes
