#!/bin/bash
cd -P -- "$(dirname "$0")" || exit 1
umask 077
# Finder 启动时未必加载终端的 PATH，同时检查常见的 Python 安装目录。
for py in "${PINGAN_PYTHON:-}" "$(command -v python3)" \
          /opt/homebrew/bin/python3 /usr/local/bin/python3 \
          /Library/Frameworks/Python.framework/Versions/Current/bin/python3 \
          /usr/bin/python3; do
  [ -n "$py" ] && [ -x "$py" ] || continue
  if [ "$py" = /usr/bin/python3 ] && [ "$(uname -s)" = Darwin ]; then
    /usr/bin/xcode-select -p >/dev/null 2>&1 || continue
  fi
  if "$py" -B -I -S -c 'import sys, sqlite3; sys.exit(sys.version_info < (3, 9))' 2>/dev/null; then
    "$py" -B -I -S run.py "$@"
    status=$?
    if [ "$status" != 0 ]; then
      read -r -p "启动未完成，请查看上方提示。按回车键退出。" _
    fi
    exit "$status"
  fi
done
printf '%s\n' '需要带有 SQLite 的 Python 3.9 或更高版本。' \
  '请从 https://www.python.org/downloads/macos/ 安装 Python 3，再双击本文件。'
read -r -p "按回车键退出。" _
exit 1
