@echo off
cd /d "%~dp0"
echo ==========================================
echo        ESTOQUE - NODE + EXPRESS
 echo ==========================================
where node >nul 2>nul
if errorlevel 1 (
 echo Node.js nao encontrado. Instale em https://nodejs.org
 pause
 exit /b 1
)
if not exist .env (
 echo ATENCAO: Configure o arquivo .env usando o .env.example e a URL do banco Supabase.
 echo Leia o README.md antes de tentar cadastrar dados.
)
if not exist node_modules (
 echo Instalando dependencias...
 call npm install
 if errorlevel 1 (echo Falha ao instalar dependencias.& pause & exit /b 1)
)
echo.
echo Abra http://localhost:3000 no navegador.
start "" "http://localhost:3000"
call npm start
pause
