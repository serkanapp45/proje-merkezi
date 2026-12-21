@echo off
title Kole Bot
cd /d "%~dp0"
echo Kole baslatiliyor... Bu pencere acik kaldigi surece bot calisir.
echo (Bot zaten arka planda calisiyorsa bu kopya kendiliginden kapanir.)
.venv\Scripts\python.exe bot\bot.py
pause
