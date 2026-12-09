@echo off
setlocal
powershell.exe -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0support\weekly-task.ps1"
set "rc=%errorlevel%"
if not "%rc%"=="0" (
    echo.
    echo If Windows blocked the downloaded script, right-click the downloaded archive or
    echo support\weekly-task.ps1, choose Properties, check Unblock, click OK, and retry.
)
echo.
pause
exit /b %rc%
