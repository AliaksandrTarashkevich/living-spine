#!/usr/bin/env python3
"""Local static server for the Three.js spine (ES modules need http://, not file://).
Usage: python3 serve.py [port]   -> opens http://localhost:8771"""
import http.server, os, sys, threading, webbrowser

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8771
os.chdir(os.path.dirname(os.path.abspath(__file__)))

class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
    def log_message(self, *a):
        pass

srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), H)
url = f'http://localhost:{PORT}/index.html'
print(f'Living Spine (Three.js) -> {url}   (Ctrl+C to stop)')
if '--no-open' not in sys.argv:
    threading.Timer(0.6, lambda: webbrowser.open(url)).start()
try:
    srv.serve_forever()
except KeyboardInterrupt:
    pass
