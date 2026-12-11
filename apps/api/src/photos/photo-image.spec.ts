import { describe, expect, it } from 'vitest';
import { detectPhotoType } from './photo-image.js';

const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);

describe('detectPhotoType', () => {
  it('recognises JPEG, PNG and WebP from the first bytes', () => {
    expect(detectPhotoType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]))?.contentType).toBe(
      'image/jpeg',
    );
    expect(
      detectPhotoType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))?.extension,
    ).toBe('png');
    expect(detectPhotoType(webp)?.contentType).toBe('image/webp');
  });

  it('refuses anything else, including a RIFF file that is not WebP', () => {
    expect(detectPhotoType(Buffer.alloc(0))).toBeNull();
    expect(detectPhotoType(Buffer.from('GIF89a......'))).toBeNull();
    expect(detectPhotoType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(
      detectPhotoType(
        Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVEfmt ')]),
      ),
    ).toBeNull();
  });
});
