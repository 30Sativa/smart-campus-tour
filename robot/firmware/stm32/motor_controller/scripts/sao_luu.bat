@echo off
rem Sao luu firmware dang nap (CHI DOC, khong ghi gi vao chip): doc toan bo 128 KB flash va thanh ghi
rem option byte FLASH_OPTR qua ST-Link, luu vao backup\. File .bin nay vua de xac dinh firmware dang chay
rem (robot/firmware/stm32/motor_controller/docs/FLASHING.md, muc "Sao luu va xac dinh"), vua la anh rollback.
rem Truoc khi chay: robot dung yen, tat stack ROS tren MiniPC, dong STM32CubeIDE va STM32CubeProgrammer.
rem MCU bi dung (halt) khoang 2 s trong luc doc roi chay tiep.
setlocal
cd /d "%~dp0.."

set "IDE=C:\ST\STM32CubeIDE_2.2.0\STM32CubeIDE\plugins"
set "OCD_BIN=%IDE%\com.st.stm32cube.ide.mcu.externaltools.openocd.win32_2.4.500.202604080855\tools\bin"
set "OCD_SCR=%IDE%\com.st.stm32cube.ide.mcu.debug.openocd_2.3.400.202606220929\resources\openocd\st_scripts"

if not exist backup mkdir backup
for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd_HHmmss"') do set "TS=%%i"
set "OUT=backup\fw_backup_%TS%.bin"

echo ================================================
echo   Doc flash 0x08000000, 128 KB -^> %OUT%
echo ================================================
rem mdw 0x40022020 = FLASH_OPTR (RDP, nBOOT0, nSWBOOT0); khong co lenh ghi, xoa hay mo khoa nao o day
"%OCD_BIN%\openocd.exe" -s "%OCD_SCR%" -f scripts\stlink.cfg -c "init; halt; dump_image %OUT% 0x08000000 0x20000; mdw 0x40022020; resume; shutdown" > backup\fw_backup_%TS%.log 2>&1
if errorlevel 1 (
  type backup\fw_backup_%TS%.log
  echo.
  echo [LOI] Doc that bai. Neu log co "RDP" hoac "read protection": DUNG LAI, KHONG mo khoa
  echo       ^(mo khoa RDP se XOA SACH flash^). Gui log nay cho nguoi phan tich.
  echo       Loi ket noi: xem docs\FLASHING.md ^(du 5 day, dong CubeIDE, ha CLOCK_FREQ^).
  pause
  exit /b 1
)
type backup\fw_backup_%TS%.log | findstr /i "0x40022020 dumped"
certutil -hashfile %OUT% SHA256
echo.
echo ================================================
echo   [OK] Da luu %OUT% va log. Gui ca hai file. Chua nap gi.
echo ================================================
pause
