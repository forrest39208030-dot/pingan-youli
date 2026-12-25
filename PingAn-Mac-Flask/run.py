"""平安有礼本机启动入口。"""
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
# 在隔离模式下只加载标准库、项目源码和随包提供的纯 Python 依赖。
sys.path[:0] = [str(ROOT), str(ROOT / "vendor")]

from werkzeug.serving import WSGIRequestHandler, make_server
from app import create_app


class QuietHandler(WSGIRequestHandler):
    def log_request(self, code="-", size="-"):
        if not str(code).startswith(("2", "3")):
            super().log_request(code, size)


def main():
    os.umask(0o077)
    if "--test" in sys.argv:
        import unittest
        suite = unittest.defaultTestLoader.discover(str(ROOT / "tests"))
        return 0 if unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful() else 1

    port = int(os.environ.get("PINGAN_PORT", "5731"))
    url = f"http://localhost:{port}/"
    # 先绑定本机端口，再打开浏览器，避免误打开同端口上的其他应用。
    try:
        server = make_server("127.0.0.1", port, create_app(), threaded=True,
                             request_handler=QuietHandler)
    except (OSError, SystemExit):
        print(f"无法监听本机端口 {port}，请检查平安有礼是否已经打开。")
        return 1
    print(f"\n平安有礼已启动   {url}\n请保留此窗口，按 Control + C 可停止服务。\n", flush=True)
    with server:
        if sys.platform == "darwin" and "--no-browser" not in sys.argv:
            try:
                subprocess.Popen(["/usr/bin/open", url])
            except OSError:
                print("请在浏览器里手动打开上方网址。")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\n本机服务已停止。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
