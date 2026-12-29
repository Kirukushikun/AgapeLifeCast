@echo off
taskkill /FI "WINDOWTITLE eq Lifecast Web Server*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq Lifecast Worker*" /T /F >nul 2>&1
