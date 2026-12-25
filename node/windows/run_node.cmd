@echo off
rem  Runs the node, its log in node-data\node.log, starting it again if it
rem  stops with a fault. Closing the window stops it.
rem    run_node.cmd [the config file; node.json]
setlocal
cd /d "%~dp0.."
set "CONFIG=%~1"
if "%CONFIG%"=="" set "CONFIG=node.json"
if "%NODE_EXE%"=="" set "NODE_EXE=node"
title Cyberspace node (close this window to stop it)
if not exist node-data mkdir node-data
echo Your node is running. Close this window to stop it.
echo Its settings: open node-data\open-settings.html
:again
for %%F in (node-data\node.log) do if %%~zF GTR 5000000 move /y node-data\node.log node-data\node.log.old >nul
"%NODE_EXE%" src\main.ts "%CONFIG%" >> node-data\node.log 2>&1
if %ERRORLEVEL%==0 exit /b 0
if %ERRORLEVEL%==1 echo It can't start: the end of node-data\node.log says why. & pause & exit /b 1
if %ERRORLEVEL%==3 echo It's already running in another window. & timeout /t 10 >nul & exit /b 3
echo It stopped with a fault (%ERRORLEVEL%): starting it again in 10 seconds.
timeout /t 10 >nul 2>&1 || ping -n 11 127.0.0.1 >nul
goto again
