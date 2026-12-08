@echo off
chcp 65001 >nul
cd /d "%~dp0"
:menu
cls
echo ===========================================
echo    PILOTE DES APPLIS  -  rien ne part sans « pousse »
echo ===========================================
echo   1. Etat des 3 applis
echo   2. Valider les mises a jour   (maj)
echo   3. Apercu en local
echo   4. Publier main               (publier)
echo   5. Revenir en arriere         (annuler)
echo   0. Quitter
echo.
set /p c=Choix :
if "%c%"=="0" exit /b
if "%c%"=="1" ( py pilote_applis.py etat & pause & goto menu )
echo.
echo   a. fort-enigma    b. workspace-neon    c. neoguet
set /p a=Appli :
if "%a%"=="a" set app=fort-enigma
if "%a%"=="b" set app=workspace-neon
if "%a%"=="c" set app=neoguet
if "%c%"=="2" py pilote_applis.py maj %app%
if "%c%"=="3" py pilote_applis.py apercu %app%
if "%c%"=="4" py pilote_applis.py publier %app%
if "%c%"=="5" py pilote_applis.py annuler %app%
pause
goto menu
