import { getApiBaseUrl } from './auth-client';

export type PhotosApiErrorKind =
  | 'session_expired'
  | 'unreadable'
  | 'unsupported'
  | 'too_big'
  | 'full'
  | 'not_allowed'
  | 'unavailable';

// Messages are written for members (UK English) and never repeat anything from the response.
export class PhotosApiError extends Error {
  constructor(
    readonly kind: PhotosApiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'PhotosApiError';
  }
}

export interface UploadedPhoto {
  id: string;
  position: number;
  // `pending` photos are still being checked and are shown to nobody yet.
  moderationStatus: 'pending' | 'approved' | 'rejected';
}

export interface PhotosClient {
  // Sends the image file itself (JPEG, PNG or WebP, up to 5 MB) to the first free slot.
  upload(memberToken: string, photo: Blob): Promise<UploadedPhoto>;
}

interface PhotosClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

const FAILURES: Record<number, [PhotosApiErrorKind, string]> = {
  400: ['unreadable', 'We could not read that photo. Please choose another.'],
  401: ['session_expired', 'Please sign in again.'],
  403: [
    'not_allowed',
    'Your account cannot do that just now. If you think this is a mistake, please contact support.',
  ],
  409: ['full', 'You already have 6 photos. Remove one to add another.'],
  413: ['too_big', 'That photo is too big. Please choose one under 5 MB.'],
  415: ['unsupported', 'Please use a JPEG, PNG or WebP photo.'],
};

export function createPhotosClient(options: PhotosClientOptions = {}): PhotosClient {
  const baseUrl = (options.baseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    async upload(memberToken, photo) {
      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}/photos`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${memberToken}`,
            'Content-Type': 'application/octet-stream',
          },
          body: photo,
        });
      } catch {
        throw new PhotosApiError(
          'unavailable',
          'We could not reach the service. Check your connection and try again.',
        );
      }
      if (response.status === 201) return (await response.json()) as UploadedPhoto;
      const [kind, message] = FAILURES[response.status] ?? [
        'unavailable',
        'We could not upload that photo just now. Please try again shortly.',
      ];
      throw new PhotosApiError(kind, message);
    },
  };
}
