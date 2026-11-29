@echo off
rem Pull the latest code, update Claude Code, then start it. Arguments are passed to claude.
cd /d "%~dp0"

echo Pulling latest from git...
git pull --ff-only || echo WARNING: git pull failed, continuing with the local copy.

echo Updating Claude Code...
call claude update || echo WARNING: update failed, continuing with the installed version.

call claude %*
