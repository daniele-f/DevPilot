@echo off
setlocal
rem Transfer to the shared launcher without adding a nested batch job.
"%~dp0start-dev.bat" --tailscale %*
