"""Local stand-in for deskhub v2 app routes (contract: brain handoffs 2026-12-17). Test-only.
Secret path + X-Desk-Key required (else bare 404); CORS only for ALLOW_ORIGIN; preflight answered.
Control: /__ctl/state (GET log), /__ctl/set (POST json: cmds, events, fail), /__ctl/reset."""
import json, sys, threading
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8766
ALLOW_ORIGIN = sys.argv[2] if len(sys.argv) > 2 else 'http://127.0.0.1:8765'
SECRET = 'test-path-words'
KEY = 'habits-test-key-123'
LOCK = threading.Lock()
ST = {'log': [], 'cmds': [], 'events': [], 'fail': None}
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def cors(self):
        o = self.headers.get('Origin')
        if o == ALLOW_ORIGIN:
            self.send_header('Access-Control-Allow-Origin', o)
            self.send_header('Vary', 'Origin')
    def reply(self, code, obj=None):
        body = b'' if obj is None else json.dumps(obj).encode()
        self.send_response(code); self.cors()
        if obj is not None: self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_OPTIONS(self):
        with LOCK: ST['log'].append({'m': 'OPTIONS', 'p': self.path})
        self.send_response(204); self.cors()
        self.send_header('Access-Control-Allow-Methods', 'GET, POST')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, X-Desk-Key')
        self.send_header('Access-Control-Max-Age', '600'); self.end_headers()
    def ctl(self, method):
        if self.path.startswith('/__ctl/state'):
            with LOCK: return self.reply(200, ST)
        if self.path.startswith('/__ctl/reset'):
            with LOCK: ST.update({'log': [], 'cmds': [], 'events': [], 'fail': None})
            return self.reply(200, {'ok': True})
        if self.path.startswith('/__ctl/set') and method == 'POST':
            n = int(self.headers.get('Content-Length') or 0); d = json.loads(self.rfile.read(n) or b'{}')
            with LOCK: ST.update({k: v for k, v in d.items() if k in ('cmds', 'events', 'fail')})
            return self.reply(200, {'ok': True})
        return self.reply(404)
    def route(self, method):
        if self.path.startswith('/__ctl/'): return self.ctl(method)
        u = urlparse(self.path)
        body = b''
        if method == 'POST':
            n = int(self.headers.get('Content-Length') or 0); body = self.rfile.read(n)
        entry = {'m': method, 'p': u.path, 'q': u.query, 'key_ok': self.headers.get('X-Desk-Key') == KEY,
                 'origin': self.headers.get('Origin'), 'ctype': self.headers.get('Content-Type'), 'bytes': len(body),
                 'body': body.decode('utf-8', 'replace') if body else None}
        with LOCK: ST['log'].append(entry); fail = ST['fail']
        pre = '/' + SECRET + '/'
        if not u.path.startswith(pre) or not entry['key_ok']: return self.reply(404)
        if fail == '500': return self.reply(500, {'ok': False})
        if fail == 'drop': self.close_connection = True; self.connection.close(); return
        sub = u.path[len(pre):]
        if method == 'POST' and sub == 'api/in/habits':
            if len(body) >= 4000: return self.reply(400, {'ok': False})
            try: json.loads(body)
            except Exception: return self.reply(400, {'ok': False})
            return self.reply(200, {'ok': True, 'stored': True})
        if method == 'GET' and sub == 'api/app/cmds':
            with LOCK: return self.reply(200, {'cmds': ST['cmds']})
        if method == 'GET' and sub == 'api/app/events':
            since = parse_qs(u.query).get('since', [None])[0]
            try: since = int(since)
            except Exception: since = None
            with LOCK: ev = [e for e in ST['events'] if since is None or e.get('rx', 0) > since]
            return self.reply(200, {'events': ev[-30:], 'now': 1797487106})
        return self.reply(404)
    def do_GET(self): self.route('GET')
    def do_POST(self): self.route('POST')
ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
