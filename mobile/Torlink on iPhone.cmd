@echo off
rem Double-click: gets the newest app and shows a square code to scan with the iPhone's camera.
rem The iPhone needs the free app "Expo Go" and the same Wi-Fi as this computer.
title Torlink on iPhone
setlocal
set "DIR=%USERPROFILE%\Desktop\Torlink-Expo"

where git >nul 2>nul || (echo Git is missing on this computer. & pause & exit /b 1)
where npm >nul 2>nul || (echo Node.js is missing on this computer: https://nodejs.org & pause & exit /b 1)

if not exist "%DIR%\mobile\package.json" (
  echo Getting the app, the first time takes a few minutes...
  git clone --depth 1 -b expo-app https://github.com/my4lifer97/EsayWeak-JL.git "%DIR%" || (pause & exit /b 1)
) else (
  git -C "%DIR%" pull --ff-only || echo Could not get the newest version, starting the one that is here.
)
rem This file may be a copy on the Desktop: it takes the newest one and starts again, once.
set "NEW=%DIR%\mobile\Torlink on iPhone.cmd"
if not defined TORLINK_AGAIN (fc /b "%~f0" "%NEW%" >nul 2>nul || (set "TORLINK_AGAIN=1" & copy /y "%NEW%" "%~f0" >nul & "%~f0" & exit /b))
cd /d "%DIR%\mobile" || (pause & exit /b 1)
call npm install --no-audit --no-fund || (pause & exit /b 1)

call npx --yes expo whoami >nul 2>nul
if errorlevel 1 (
  echo.
  echo Sign in to your free Expo account. A browser page opens now.
  echo Use the same account in the Expo Go app on the iPhone.
  call npx --yes expo login
)
call npx --yes expo whoami >nul 2>nul || (echo Not signed in. Close this window and open it again. & pause & exit /b 1)

echo.
echo   1 = the iPhone and this computer are on the same Wi-Fi
echo   2 = they are not, or 1 did not open on the iPhone
choice /c 12 /n /t 15 /d 1 /m "  Press 1 or 2: "
if errorlevel 2 (set "HOW=tunnel") else (set "HOW=lan")
rem While this window is open, changes are fetched every minute and show on the iPhone by themselves.
start "" /b powershell -NoProfile -Command "$p = (Get-CimInstance Win32_Process -Filter ('ProcessId=' + $PID)).ParentProcessId; while (Get-Process -Id $p -ErrorAction SilentlyContinue) { git -C '%DIR%' pull --ff-only -q 2>&1 | Out-Null; Start-Sleep 60 }"
if "%HOW%"=="tunnel" (
  call npm install --no-save --no-audit --no-fund @expo/ngrok
  call npx --yes expo start --tunnel
) else (
  call npx --yes expo start --lan
)
pause
