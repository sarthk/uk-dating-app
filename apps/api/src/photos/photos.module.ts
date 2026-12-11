import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { DatabaseService } from '../database/database.service.js';
import { createPhotoStorage, PHOTO_STORAGE, type PhotoStorage } from './photo-storage.js';
import { PhotosController } from './photos.controller.js';
import { PhotosService } from './photos.service.js';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [PhotosController],
  providers: [
    { provide: PHOTO_STORAGE, useFactory: () => createPhotoStorage(process.env.NODE_ENV) },
    {
      provide: PhotosService,
      inject: [DatabaseService, PHOTO_STORAGE],
      useFactory: (database: DatabaseService, storage: PhotoStorage) =>
        new PhotosService(database.pool, storage),
    },
  ],
})
export class PhotosModule {}
