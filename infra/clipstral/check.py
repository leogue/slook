"""Exercise the local model over HTTP without network access or private samples."""
import io
import json
import math
import os
import time
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener


SAMPLES = [('red', 'circle', 'un cercle rouge'),
           ('blue', 'square', 'un carré bleu'),
           ('green', 'triangle', 'un triangle vert')]


def picture(color, shape):
    from PIL import Image, ImageDraw
    image = Image.new('RGB', (384, 288), 'white')
    draw = ImageDraw.Draw(image)
    if shape == 'circle':
        draw.ellipse((80, 32, 304, 256), fill=color)
    elif shape == 'square':
        draw.rectangle((80, 32, 304, 256), fill=color)
    else:
        draw.polygon([(192, 32), (80, 256), (304, 256)], fill=color)
    data = io.BytesIO()
    image.save(data, format='PNG')
    return data.getvalue()


def encode(kind, data):
    request = Request('http://127.0.0.1:8080/' + kind, data=data,
                      headers={'Content-Type': 'application/octet-stream'})
    with build_opener(ProxyHandler({})).open(request, timeout=30) as response:
        result = json.loads(response.read(65537))
    if result['model'] != 'clipstral-' + os.environ['SLOOK_CLIPSTRAL_REVISION']:
        raise ValueError('unexpected model revision')
    vector = result['embedding']
    if len(vector) != 1024 or not math.isclose(math.hypot(*vector), 1.0, abs_tol=0.0004):
        raise ValueError('invalid embedding')
    return vector


def check(infer):
    started = time.monotonic()
    images = [infer('image', picture(color, shape)) for color, shape, _ in SAMPLES]
    texts = [infer('text', caption.encode('utf-8')) for _, _, caption in SAMPLES]
    for group in (images, texts):
        if len({tuple(v) for v in group}) != len(group):
            raise ValueError('identical outputs for distinct inputs')
    hits = 0
    for index, text in enumerate(texts):
        scores = [math.fsum(a * b for a, b in zip(text, image)) for image in images]
        if scores[index] > max(s for i, s in enumerate(scores) if i != index):
            hits += 1
    return {'pairs': len(SAMPLES), 'text_to_image_top1': hits,
            'elapsed_seconds': round(time.monotonic() - started, 2)}


if __name__ == '__main__':
    report = check(encode)
    try:
        encode('image', b'not a picture')
    except HTTPError as error:
        if error.code != 422:
            raise
    else:
        raise ValueError('invalid image accepted')
    print(json.dumps(report))
