import http.server, ssl, urllib.parse, html
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        host = self.headers.get('Host', '').split(':')[0]
        u = urllib.parse.urlparse(self.path); q = urllib.parse.parse_qs(u.query)
        if 'google' in host and u.path == '/search':
            query = q.get('q', [''])[0]
            body = f'''<title>{html.escape(query)} - Google Search</title><h1>Results for {html.escape(query)}</h1>
            <p><a id="r1" target="_blank" href="https://www.rtings.test/keyboard/reviews/keychron-q1">Keychron Q1 review: is it actually quiet?</a></p>
            <p><a id="r2" href="https://www.reddit.test/r/MechanicalKeyboards/quiet">Quietest switches for a dorm room</a></p>
            <article><h3>The 7 best silent keyboards of 2026</h3><a id="r3" href="https://www.theverge.test/best-silent-keyboards">Read more</a></article>'''
        else:
            name = (u.path.strip('/').split('/')[-1] or host).replace('-', ' ').title()
            body = f'''<title>{html.escape(name)} | {host}</title><h1>{html.escape(name)}</h1>
            <p><a id="next" href="https://{host}/compare/switch-comparison-chart">Switch comparison chart</a></p>
            <p><a id="blank" target="_blank" href="https://shop.keychron.test/q1-max">Buy the Q1 Max</a></p>
            <p style="height:900px">…</p>'''
        data = ('<!doctype html><meta charset=utf-8><body style="font:16px system-ui;padding:40px;max-width:700px">' + body).encode()
        self.send_response(200); self.send_header('Content-Type', 'text/html; charset=utf-8'); self.send_header('Content-Length', str(len(data))); self.end_headers(); self.wfile.write(data)
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8443), H)
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); ctx.load_cert_chain('cert.pem', 'key.pem')
srv.socket = ctx.wrap_socket(srv.socket, server_side=True); srv.serve_forever()
