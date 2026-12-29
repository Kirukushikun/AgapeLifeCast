@echo off
cd /d "C:\laragon\www\agape-lifecast"

REM Start the web server (hidden)
start "Lifecast Web Server" /min cmd /c "php artisan serve"

REM Start the background job worker (hidden)
start "Lifecast Worker" /min cmd /c "php artisan queue:work --tries=3 --sleep=3"

REM Give the server a moment to boot
timeout /t 3 /nobreak >nul

REM Open the app in the default browser
start "" "http://localhost:8000"
