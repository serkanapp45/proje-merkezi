@echo off
cd /d "%~dp0"
echo Arka planda calisan Kole durduruluyor...
schtasks /End /TN "Kole Bot" >nul 2>&1
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='pythonw.exe'\" | Where-Object { $_.CommandLine -like '*bot\bot.py*' } | ForEach-Object { taskkill /T /F /PID $_.ProcessId }"
echo Durduruldu. Tekrar baslatmak icin bilgisayari yeniden acin ya da baslat.bat'a cift tiklayin.
pause
