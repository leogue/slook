"""Local-only model adapter. Never fetch media or weights, never log inputs."""
import io
import json
import os
import re
from http.server import BaseHTTPRequestHandler, HTTPServer


def load_encoder():
    import torch
    from PIL import Image
    from transformers import AutoImageProcessor, AutoModel, AutoTokenizer

    # The operator must review the checkpoint's Python code before mounting it.
    opts = dict(local_files_only=True, trust_remote_code=True)
    model = AutoModel.from_pretrained('/model', dtype=torch.float32, **opts).eval()
    tokenizer = AutoTokenizer.from_pretrained('/model', **opts)
    processor = AutoImageProcessor.from_pretrained('/model', **opts)

    @torch.inference_mode()
    def encode(path, data):
        if path == '/text':
            tokens = tokenizer([data.decode('utf-8')], padding=True, return_tensors='pt')
            if tokens.input_ids.shape[1] > 2048:
                raise ValueError('too many tokens')
            features = model.get_text_features(tokens.input_ids, tokens.attention_mask)
        else:
            with Image.open(io.BytesIO(data), formats=['PNG', 'JPEG']) as image:
                if image.width * image.height > 12000000 or getattr(image, 'n_frames', 1) != 1:
                    raise ValueError('unsupported image')
                pixels = processor([image.convert('RGB')])['pixel_values']
            features = model.get_image_features([p.to(dtype=torch.float32) for p in pixels])
        return features[0].float().tolist()
    return encode


def serve(encode):
    revision = os.environ['SLOOK_CLIPSTRAL_REVISION']
    if not re.fullmatch('[a-f0-9]{40}', revision):
        raise ValueError('invalid revision')

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if self.path != '/healthz':
                self.send_error(404)
                return
            self.send_response(204)
            self.end_headers()

        def do_POST(self):
            try:
                length = int(self.headers.get('Content-Length', '0'))
                limit = {'/text': 16384, '/image': 8388608}.get(self.path, 0)
                if not 0 < length <= limit:
                    raise ValueError('invalid length')
                data = self.rfile.read(length)
                if len(data) != length:
                    raise ValueError('truncated body')
                result = json.dumps({'model': 'clipstral-' + revision,
                                     'embedding': encode(self.path, data)}, allow_nan=False).encode()
            except Exception:
                self.send_error(422)
                return
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(result)))
            self.end_headers()
            self.wfile.write(result)

    class Server(HTTPServer):
        def get_request(self):
            conn, peer = super().get_request()
            conn.settimeout(10)
            return conn, peer

    Server(('0.0.0.0', 8080), Handler).serve_forever()


if __name__ == '__main__':
    serve(load_encoder())
