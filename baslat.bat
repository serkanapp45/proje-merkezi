@echo off
title SA Proje Asistani
cd /d "%~dp0"
echo SA Proje Asistani baslatiliyor... Bu pencere acik kaldigi surece bot calisir.
.venv\Scripts\python.exe bot\bot.py
pause
