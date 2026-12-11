export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

export interface PhotoImageType {
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  extension: 'jpg' | 'png' | 'webp';
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Decides the type from the file's own first bytes, never from the name or header the client sent.
export function detectPhotoType(bytes: Buffer): PhotoImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { contentType: 'image/jpeg', extension: 'jpg' };
  }
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return { contentType: 'image/png', extension: 'png' };
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('latin1') === 'RIFF' &&
    bytes.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return { contentType: 'image/webp', extension: 'webp' };
  }
  return null;
}

// Removes EXIF (including GPS location), XMP, IPTC, comments, timestamps and anything trailing the
// image, so no photo is stored with where or when it was taken. Returns null if the file is damaged.
// ponytail: this cuts metadata out of the file without re-encoding, so pixels stay untouched; a
// real re-encode (for example sharp) would also catch data hidden inside the pixels.
export function stripPhotoMetadata(bytes: Buffer, type: PhotoImageType): Buffer | null {
  try {
    if (type.contentType === 'image/jpeg') return stripJpeg(bytes);
    if (type.contentType === 'image/png') return stripPng(bytes);
    return stripWebp(bytes);
  } catch {
    return null;
  }
}

function stripJpeg(b: Buffer): Buffer | null {
  const parts: Buffer[] = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1] as number;
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (marker === 0xda) {
      const end = b.indexOf(Buffer.from([0xff, 0xd9]), i);
      if (end === -1) return null;
      parts.push(b.subarray(i, end + 2));
      return Buffer.concat(parts);
    }
    const length = b.readUInt16BE(i + 2);
    const segment = b.subarray(i, i + 2 + length);
    if (
      length < 2 ||
      i + 2 + length > b.length ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd9)
    ) {
      return null;
    }
    // Keep JFIF (APP0), the ICC colour profile (APP2) and Adobe's colour flag (APP14); drop other APPn and comments.
    const keep =
      marker === 0xe0 ||
      (marker === 0xe2 && segment.subarray(4, 15).toString('latin1') === 'ICC_PROFILE') ||
      (marker === 0xee && segment.subarray(4, 9).toString('latin1') === 'Adobe') ||
      !((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe);
    if (keep) parts.push(segment);
    i += 2 + length;
  }
  return null;
}

const PNG_METADATA_CHUNKS = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

function stripPng(b: Buffer): Buffer | null {
  const parts: Buffer[] = [b.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= b.length) {
    const end = i + 12 + b.readUInt32BE(i);
    if (end > b.length) return null;
    const name = b.subarray(i + 4, i + 8).toString('latin1');
    if (!PNG_METADATA_CHUNKS.has(name)) parts.push(b.subarray(i, end));
    if (name === 'IEND') return Buffer.concat(parts);
    i = end;
  }
  return null;
}

function stripWebp(b: Buffer): Buffer | null {
  const riffEnd = 8 + b.readUInt32LE(4);
  if (riffEnd > b.length) return null;
  const parts: Buffer[] = [];
  let i = 12;
  while (i + 8 <= riffEnd) {
    const name = b.subarray(i, i + 4).toString('latin1');
    const end = i + 8 + b.readUInt32LE(i + 4) + (b.readUInt32LE(i + 4) % 2);
    if (end > riffEnd) return null;
    if (name !== 'EXIF' && name !== 'XMP ') {
      const chunk = Buffer.from(b.subarray(i, end));
      // The VP8X header flags say whether EXIF (0x08) and XMP (0x04) are present.
      if (name === 'VP8X' && chunk.length > 8) chunk[8] = (chunk[8] as number) & ~0x0c;
      parts.push(chunk);
    }
    i = end;
  }
  if (i !== riffEnd) return null;
  const body = Buffer.concat(parts);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(4 + body.length, 4);
  header.write('WEBP', 8, 'latin1');
  return Buffer.concat([header, body]);
}
