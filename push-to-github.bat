@echo off
chcp 65001 >nul
cd /d "D:\CodePark\driving-world"
echo ============================================
echo  Push CodePark v0.1 to GitHub
echo  Repo: https://github.com/zq11444/CodePark.git
echo ============================================
echo.
echo  IMPORTANT: make sure GitHub is reachable first.
echo  (open https://github.com in your browser)
echo.
git remote set-url origin https://github.com/zq11444/CodePark.git
echo [1/2] pushing branch main ...
git push -u origin main
if errorlevel 1 goto fail
echo [2/2] pushing tag v0.1 ...
git push origin v0.1
if errorlevel 1 goto fail
echo.
echo  SUCCESS: v0.1 released on GitHub.
pause
exit /b 0
:fail
echo.
echo  FAILED. Common causes:
echo   - GitHub not reachable (Steam++/FlClash proxy not working for git)
echo   - not logged in: use a Personal Access Token when Git Credential
echo     Manager pops up (GitHub no longer accepts account password)
pause
exit /b 1
