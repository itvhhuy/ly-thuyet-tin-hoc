@echo off
chcp 65001 >nul
echo ============================================================
echo   CAP NHAT NGAN HANG CAU HOI TU THU MUC LY-THUYET (.DOCX)
echo ============================================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\build-questions.ps1"
echo.
if %ERRORLEVEL% EQU 0 (
  echo [HOAN TAT] Ngan hang cau hoi da duoc cap nhat thanh cong!
) else (
  echo [LOI] Co loi xay ra khi cap nhat ngan hang cau hoi.
)
echo.
pause
