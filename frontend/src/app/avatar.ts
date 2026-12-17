/** The server stores 64 × 64 RGBA pixels: no image decoder runs on it. */
const SIDE = 64;

function canvas() {
  const element = document.createElement('canvas');
  element.width = SIDE;
  element.height = SIDE;
  const context = element.getContext('2d');
  if (!context) throw new Error('Canvas unavailable');
  return { element, context };
}

export async function pixelsToUrl(pixels: Blob): Promise<string> {
  const { element, context } = canvas();
  const data = new Uint8ClampedArray(await pixels.arrayBuffer());
  context.putImageData(new ImageData(data, SIDE, SIDE), 0, 0);
  return element.toDataURL('image/png');
}

/** Centered square crop, decoded in this browser only. */
export async function imageToPixels(file: Blob): Promise<Blob> {
  const image = await createImageBitmap(file);
  const { context } = canvas();
  const side = Math.min(image.width, image.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(
    image,
    (image.width - side) / 2,
    (image.height - side) / 2,
    side,
    side,
    0,
    0,
    SIDE,
    SIDE,
  );
  image.close();
  return new Blob([context.getImageData(0, 0, SIDE, SIDE).data]);
}
