import {
  BadRequestException,
  Controller,
  ConflictException,
  Inject,
  PayloadTooLargeException,
  Post,
  Req,
  UnauthorizedException,
  UnsupportedMediaTypeException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { type CurrentMember, CurrentUser } from '../auth/current-user.js';
import { MemberAuthGuard } from '../auth/member-auth.guard.js';
import { detectPhotoType, MAX_PHOTO_BYTES, stripPhotoMetadata } from './photo-image.js';
import { type UploadedPhoto, PhotosService } from './photos.service.js';

const TOO_BIG = `That photo is too big. Please choose one under ${MAX_PHOTO_BYTES / 1024 / 1024} MB.`;

async function readBody(req: Request): Promise<Buffer> {
  if (Number(req.headers['content-length']) > MAX_PHOTO_BYTES) {
    throw new PayloadTooLargeException(TOO_BIG);
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_PHOTO_BYTES) {
      throw new PayloadTooLargeException(TOO_BIG);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

@Controller('photos')
@UseGuards(MemberAuthGuard)
export class PhotosController {
  constructor(@Inject(PhotosService) private readonly photos: PhotosService) {}

  // The request body is the image file itself (JPEG, PNG or WebP), not a form.
  @Post()
  async upload(@CurrentUser() member: CurrentMember, @Req() req: Request): Promise<UploadedPhoto> {
    const bytes = await readBody(req);
    if (bytes.length === 0) {
      throw new BadRequestException('Please choose a photo to upload.');
    }
    const type = detectPhotoType(bytes);
    if (type === null) {
      throw new UnsupportedMediaTypeException('Please use a JPEG, PNG or WebP photo.');
    }
    const clean = stripPhotoMetadata(bytes, type);
    if (clean === null) {
      throw new BadRequestException('We could not read that photo. Please choose another.');
    }
    try {
      const result = await this.photos.upload(member.userId, clean, type);
      if (result.outcome === 'full') {
        throw new ConflictException('You already have 6 photos. Remove one to add another.');
      }
      return result.photo;
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        throw new UnauthorizedException('Please sign in again.');
      }
      throw error;
    }
  }
}

// 23503: the member row no longer exists (deleted between the sign-in check and the insert).
function isForeignKeyViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: string }).code === '23503'
  );
}
