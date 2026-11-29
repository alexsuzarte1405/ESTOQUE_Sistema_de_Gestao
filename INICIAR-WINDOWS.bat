@echo off
rem Dois cliques aqui para ligar o sistema no Windows
cd /d "%~dp0"
if not exist node_modules call npm install
start "" http://localhost:3000
call npm start
pause
