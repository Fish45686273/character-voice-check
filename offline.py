"""Standard-library-only demo. Serve the UI with browser-local example data."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import argparse
import webbrowser

ROOT = Path(__file__).resolve().parent / 'src'


class Demo(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js':'text/javascript',
                      '.css':'text/css', '.json':'application/json'}

    def __init__(self,*args,**kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self,*args):
        pass

    def list_directory(self,path):
        self.send_error(404)
        return None

    def send_head(self):
        if self.headers.get('Host') != f'127.0.0.1:{self.server.server_port}':
            self.send_error(403)
            return None
        if self.path.split('?')[0] == '/api/health':
            data = b'{"ok":false,"mode":"mock"}'
            self.send_response(200)
            self.send_header('Content-Type','application/json')
            self.send_header('Content-Length',str(len(data)))
            self.end_headers()
            if self.command != 'HEAD':
                self.wfile.write(data)
            return None
        if not Path(self.translate_path(self.path)).resolve().is_relative_to(ROOT):
            self.send_error(403)
            return None
        return super().send_head()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--open',action='store_true')
    parser.add_argument('--port', type=int, default=8038)
    args = parser.parse_args()
    try:
        server = ThreadingHTTPServer(('127.0.0.1',args.port),Demo)
    except OSError:
        raise SystemExit(f'Cannot start demo. Check whether port {args.port} is already in use.')
    with server:
        url = f'http://127.0.0.1:{server.server_port}/'
        print('Offline demo:',url,'  Ctrl+C to stop',flush=True)
        if args.open:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
