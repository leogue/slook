"""Offline contract test for the diagnostic, not model quality."""
import io
import unittest
from unittest.mock import patch
from PIL import Image

import check


class CheckTests(unittest.TestCase):
    def test_scoring_and_pngs(self):
        def synthetic(kind, data):
            if kind == 'image':
                with Image.open(io.BytesIO(data)) as picture:
                    r, g, b = picture.getpixel((192, 144))
                    label = [r, b, g].index(max(r, b, g))
            else:
                label = [caption for _, _, caption in check.SAMPLES].index(data.decode())
            return [float(i == label) for i in range(1024)]

        self.assertEqual(check.check(synthetic)['text_to_image_top1'], 3)
        with self.assertRaises(ValueError):
            check.check(lambda kind, data: [0.03125] * 1024)

    @patch.dict('os.environ', {'SLOOK_CLIPSTRAL_REVISION': 'a' * 40})
    @patch('check.build_opener')
    def test_invalid_responses(self, opener):
        for model, vector in [('different', [0.03125] * 1024),
                              ('clipstral-' + 'a' * 40, [0.0] * 1024),
                              ('clipstral-' + 'a' * 40, [0.03125] * 384)]:
            response = check.json.dumps({'model': model, 'embedding': vector}).encode()
            opener.return_value.open.return_value = io.BytesIO(response)
            with self.assertRaises(ValueError):
                check.encode('text', b'test')


if __name__ == '__main__':
    unittest.main()
