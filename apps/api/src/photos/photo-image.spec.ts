import { describe, expect, it } from 'vitest';
import { detectPhotoType, stripPhotoMetadata } from './photo-image.js';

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

const seg = (marker: number, payload: Buffer) =>
  Buffer.concat([Buffer.from([0xff, marker, 0, payload.length + 2]), payload]);
const text = (b: Buffer | null) => b?.toString('latin1') ?? '';
const type = (contentType: 'image/jpeg' | 'image/png' | 'image/webp') =>
  detectPhotoType(
    contentType === 'image/jpeg'
      ? Buffer.from([0xff, 0xd8, 0xff])
      : contentType === 'image/png'
        ? Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
        : webp,
  ) as NonNullable<ReturnType<typeof detectPhotoType>>;

describe('stripPhotoMetadata', () => {
  it('removes EXIF, XMP, comments and trailing data from a JPEG but keeps the picture and colour profile', () => {
    const jpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      seg(0xe0, Buffer.from('JFIF\0-----------')),
      seg(0xe1, Buffer.from('Exif\0\0GPS-LEEDS')),
      seg(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0XMP-HOME')),
      seg(0xed, Buffer.from('Photoshop 3.0\0IPTC-NAME')),
      seg(0xfe, Buffer.from('COMMENT-TEXT')),
      seg(0xe2, Buffer.from('ICC_PROFILE\0colours')),
      seg(0xdb, Buffer.alloc(65, 3)),
      Buffer.from([0xff, 0xda, 0xff, 0x00, 7, 7, 0xff, 0xd9]),
      Buffer.from('TRAILER-WITH-GPS'),
    ]);
    const out = text(stripPhotoMetadata(jpeg, type('image/jpeg')));
    for (const gone of ['GPS-LEEDS', 'XMP-HOME', 'IPTC-NAME', 'COMMENT-TEXT', 'TRAILER']) {
      expect(out).not.toContain(gone);
    }
    expect(out).toContain('JFIF');
    expect(out).toContain('ICC_PROFILE');
    expect(out.endsWith('\xff\xd9')).toBe(true);
  });

  it('refuses a damaged JPEG', () => {
    expect(
      stripPhotoMetadata(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 99]), type('image/jpeg')),
    ).toBeNull();
    expect(
      stripPhotoMetadata(Buffer.from([0xff, 0xd8, 0xff, 0xda, 1, 2]), type('image/jpeg')),
    ).toBeNull();
  });

  const chunk = (name: string, payload: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(payload.length, 0);
    head.write(name, 4, 'latin1');
    return Buffer.concat([head, payload, Buffer.alloc(4)]);
  };

  it('removes text, EXIF and time chunks from a PNG and anything after the end', () => {
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', Buffer.alloc(13)),
      chunk('eXIf', Buffer.from('GPS-LEEDS')),
      chunk('tEXt', Buffer.from('Comment\0NOTE')),
      chunk('tIME', Buffer.alloc(7)),
      chunk('IDAT', Buffer.from('PIXELS')),
      chunk('IEND', Buffer.alloc(0)),
      Buffer.from('TRAILER'),
    ]);
    const out = text(stripPhotoMetadata(png, type('image/png')));
    expect(out).not.toMatch(/GPS-LEEDS|NOTE|eXIf|tEXt|tIME|TRAILER/);
    expect(out).toContain('PIXELS');
    expect(stripPhotoMetadata(png.subarray(0, 40), type('image/png'))).toBeNull();
  });

  it('removes EXIF and XMP chunks from a WebP, clears their flags and fixes the size', () => {
    const riffChunk = (name: string, payload: Buffer) => {
      const head = Buffer.alloc(8);
      head.write(name, 0, 'latin1');
      head.writeUInt32LE(payload.length, 4);
      return Buffer.concat([head, payload, Buffer.alloc(payload.length % 2)]);
    };
    const vp8x = Buffer.alloc(10);
    vp8x[0] = 0x08 | 0x04 | 0x10;
    const body = Buffer.concat([
      Buffer.from('WEBP'),
      riffChunk('VP8X', vp8x),
      riffChunk('VP8 ', Buffer.from('PIXELS')),
      riffChunk('EXIF', Buffer.from('GPS-LEEDS!')),
      riffChunk('XMP ', Buffer.from('XMP-HOME')),
    ]);
    const size = Buffer.alloc(4);
    size.writeUInt32LE(body.length, 0);
    const file = Buffer.concat([Buffer.from('RIFF'), size, body]);
    const out = stripPhotoMetadata(file, type('image/webp')) as Buffer;
    expect(text(out)).not.toMatch(/GPS-LEEDS|XMP-HOME|EXIF|XMP /);
    expect(text(out)).toContain('PIXELS');
    expect(out[20]).toBe(0x10);
    expect(out.readUInt32LE(4)).toBe(out.length - 8);
    expect(stripPhotoMetadata(file.subarray(0, 30), type('image/webp'))).toBeNull();
  });
});
