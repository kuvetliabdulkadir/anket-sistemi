import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { cleanPhoto, PHOTO_LIMIT } from './photo.js';
import { gonderimiDogrula } from './submit-validate.js';

describe('photo', () => {
  it.each(['png', 'jpeg', 'webp'] as const)(
    'converts %s from pixels only',
    async (format) => {
      const original = await sharp({
        create: { width: 2000, height: 100, channels: 3, background: 'red' },
      })
        .withExif({ IFD0: { Artist: 'PrivateName' } })
        .toFormat(format)
        .toBuffer();
      const { image, thumb } = await cleanPhoto(
        Buffer.concat([original, Buffer.from('hidden-data')]),
      );
      expect(await sharp(image).metadata()).toMatchObject({
        format: 'webp',
        width: 1920,
      });
      expect((await sharp(thumb).metadata()).width).toBe(240);
      for (const file of [image, thumb]) {
        expect((await sharp(file).metadata()).exif).toBeUndefined();
        expect(file.includes('hidden-data')).toBe(false);
      }
    },
  );
  it('rejects invalid and oversized files', async () => {
    for (const file of [
      Buffer.from('<svg></svg>'),
      Buffer.alloc(PHOTO_LIMIT + 1),
      Buffer.from('RIFF0000WEBPbroken'),
    ])
      await expect(cleanPhoto(file)).rejects.toThrow();
  });
  it('checks required answers, count and unique references', () => {
    const id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const doc = {
      sections: [
        {
          questions: [{ id: 'a', type: 'photo', required: true, maxItems: 2 }],
        },
      ],
    };
    const check = (a: string[]) => gonderimiDogrula(doc, { a }, {}).hatalar;
    expect(check([id])).toEqual({});
    for (const input of [
      [],
      [id, id],
      ['bad'],
      [id, id.replace('a', 'b'), id.replace('a', 'c')],
    ])
      expect(check(input)).toHaveProperty('a');
  });
});
