@echo off
rem Tetris — launch via local static server (ES modules require http://)
cd /d "%~dp0"
node server.mjs
if errorlevel 1 (
  echo Node.js was not found, or the server failed to start.
  pause
)