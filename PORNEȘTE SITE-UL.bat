@echo off
title STB Navigator - Pornire
cd /d "%~dp0"
echo =====================================
echo          STB NAVIGATOR
echo =====================================
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nu este instalat. Instaleaza Node.js LTS de la https://nodejs.org/
  pause
  exit /b 1
)

echo.
echo Verific si instalez dependentele necesare...
call npm install
if errorlevel 1 (
  echo.
  echo Instalarea dependetelor a esuat. Verifica internetul si incearca din nou.
  pause
  exit /b 1
)

echo.
echo Pornesc backend-ul TPBI intr-o fereastra separata...
start "STB Navigator - API TPBI" cmd /k "cd /d ""%~dp0"" && node server.mjs"
timeout /t 3 /nobreak >nul

echo.
echo Pornesc site-ul...
call npm run dev
pause
