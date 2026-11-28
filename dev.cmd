@echo off
rem Local dev server with auto reload: http://127.0.0.1:8000
cd /d "%~dp0"
npx --yes browser-sync@3.0.4 start --server --files "*.html,*.css,*.js,*.svg,templates/**" --listen 127.0.0.1 --port 8000 --no-ui --no-notify --no-open --no-inject-changes
