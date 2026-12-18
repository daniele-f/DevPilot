@echo off
setlocal
pushd "%~dp0" || exit /b 1
title DevPilot - Desktop development

rem Prefer the private Rust installation used for this checkout's Windows build.
if exist ".local\desktop-cargo\bin\cargo.exe" (
    set "CARGO_HOME=%CD%\.local\desktop-cargo"
    set "RUSTUP_HOME=%CD%\.local\desktop-rustup"
)
if not defined CARGO_HOME set "CARGO_HOME=%USERPROFILE%\.cargo"
set "PATH=%CARGO_HOME%\bin;%PATH%"

cargo --version || goto failed
node --version || goto failed
call npm.cmd run desktop
if errorlevel 1 goto failed
popd
exit /b 0

:failed
echo Desktop launch failed. Check the error above.
popd
pause
exit /b 1
