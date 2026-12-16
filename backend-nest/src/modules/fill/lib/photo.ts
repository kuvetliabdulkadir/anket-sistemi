import sharp from 'sharp';
import { ApiError } from '../../../common/http/api-error.js';

export const PHOTO_LIMIT = 2 * 1024 * 1024;

export async function cleanPhoto(input: Buffer) {
  if (
    input.length < 12 ||
    input.length > PHOTO_LIMIT ||
    !(
      input.readUInt16BE(0) === 0xffd8 ||
      input.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ||
      (input.toString('ascii', 0, 4) === 'RIFF' &&
        input.toString('ascii', 8, 12) === 'WEBP')
    )
  ) {
    throw new ApiError(400, 'PHOTO_INVALID');
  }
  try {
    const decoder = sharp(input, {
      limitInputPixels: 40000000,
      failOn: 'warning',
    });
    const meta = await decoder.metadata();
    if (!['jpeg', 'png', 'webp'].includes(meta.format) || (meta.pages ?? 1) > 1)
      throw new ApiError(400, 'PHOTO_INVALID');
    const { data, info } = await decoder
      .rotate()
      .resize(1920, 1920, { fit: 'inside', withoutEnlargement: true })
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true });
    const encode = (size: number) =>
      sharp(data, { raw: info })
        .resize(size, size, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();
    const image = await encode(1920);
    if (image.length > PHOTO_LIMIT) throw new ApiError(400, 'PHOTO_INVALID');
    return { image, thumb: await encode(240) };
  } catch {
    throw new ApiError(400, 'PHOTO_INVALID');
  }
}
