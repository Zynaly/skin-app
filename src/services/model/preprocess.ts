// Photo → model input. Mirrors the training/inference transform: centre-crop to a square,
// resize to S×S, RGB. The exported model does the ImageNet normalisation itself, so this
// returns raw 0..255 values in channel-first order.

import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import jpeg from 'jpeg-js';

import { sampleModule } from '@/components/ScanImage';
import { isSample, sampleName } from '@/services/images';
import { rgbToChw } from './pixels';

async function localUri(uri: string): Promise<string> {
  if (!isSample(uri)) return uri;
  const asset = Asset.fromModule(sampleModule(sampleName(uri)));
  await asset.downloadAsync();
  return asset.localUri ?? asset.uri;
}

/** Returns Float32Array [3*S*S], CHW, RGB, 0..255. EXIF orientation is applied by the manipulator. */
export async function toModelPixels(uri: string, size: number): Promise<Float32Array> {
  const src = await localUri(uri);
  const full = await ImageManipulator.manipulate(src).renderAsync();
  const side = Math.min(full.width, full.height);
  const square = await ImageManipulator.manipulate(src)
    .crop({ originX: Math.floor((full.width - side) / 2), originY: Math.floor((full.height - side) / 2), width: side, height: side })
    .resize({ width: size, height: size })
    .renderAsync();
  const saved = await square.saveAsync({ format: SaveFormat.JPEG, compress: 1 });

  const bytes = await new File(saved.uri).bytes();
  const img = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: false });
  if (img.width !== size || img.height !== size) throw new Error(`Unexpected image size ${img.width}×${img.height}`);

  return rgbToChw(img.data, size);
}
