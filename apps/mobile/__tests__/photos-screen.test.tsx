import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { PhotosApiError, type PhotosClient, type UploadedPhoto } from '../src/api/photos-client';
import { PhotosClientProvider } from '../src/api/photos-client-context';
import { getSession, setSession } from '../src/auth/session';
import PhotosScreen from '../app/photos';

const mockPick = jest.fn<(options: Record<string, unknown>) => Promise<unknown>>();
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: (options: Record<string, unknown>) => mockPick(options),
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
}));

const photo = (id: string, moderationStatus: UploadedPhoto['moderationStatus']): UploadedPhoto => ({
  id,
  position: 1,
  moderationStatus,
});

function pickedAssets(count: number) {
  return {
    canceled: false,
    assets: Array.from({ length: count }, (_, i) => ({ uri: `file:///photo-${i}.jpg` })),
  };
}

async function renderWith(upload: PhotosClient['upload']): Promise<void> {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <PhotosClientProvider client={{ upload }}>{children}</PhotosClientProvider>
  );
  await render(<PhotosScreen />, { wrapper });
}

describe('PhotosScreen', () => {
  beforeEach(() => {
    mockPick.mockReset();
    setSession({ outcome: 'member', token: 'member-token' });
    globalThis.fetch = jest.fn(async () => new Response('image-bytes')) as typeof fetch;
  });

  it('labels the heading, the count and the choose button for screen readers', async () => {
    await renderWith(jest.fn<PhotosClient['upload']>());

    expect(screen.getByRole('header', { name: 'Your photos' })).toBeTruthy();
    expect(screen.getByText('0 of 3 approved photos so far.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose photos' })).toBeTruthy();
  });

  it('uploads each chosen photo in order and labels its status', async () => {
    mockPick.mockResolvedValue(pickedAssets(3));
    const upload = jest
      .fn<PhotosClient['upload']>()
      .mockResolvedValueOnce(photo('a', 'approved'))
      .mockResolvedValueOnce(photo('b', 'pending'))
      .mockResolvedValueOnce(photo('c', 'rejected'));
    await renderWith(upload);

    await fireEvent.press(screen.getByRole('button', { name: 'Choose photos' }));

    await waitFor(() =>
      expect(
        screen.getByLabelText('Photo 3: Not accepted. Please choose a different photo.'),
      ).toBeTruthy(),
    );
    expect(upload).toHaveBeenCalledTimes(3);
    expect(upload.mock.calls[0]?.[0]).toBe('member-token');
    expect(mockPick).toHaveBeenCalledWith(
      expect.objectContaining({
        allowsMultipleSelection: true,
        selectionLimit: 6,
        preferredAssetRepresentationMode: 'compatible',
      }),
    );
    expect(screen.getByLabelText('Photo 1: Approved')).toBeTruthy();
    expect(screen.getByLabelText('Photo 2: Checking')).toBeTruthy();
    expect(screen.getByText('1 of 3 approved photos so far.')).toBeTruthy();
  });

  it('lets only the free slots be chosen, and stops at six', async () => {
    mockPick.mockResolvedValue(pickedAssets(6));
    const upload = jest.fn<PhotosClient['upload']>().mockResolvedValue(photo('a', 'approved'));
    await renderWith(upload);

    await fireEvent.press(screen.getByRole('button', { name: 'Choose photos' }));

    await waitFor(() => expect(screen.getByText('6 of 3 approved photos so far.')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Choose photos' }).props.accessibilityState).toEqual(
      expect.objectContaining({ disabled: true }),
    );
  });

  it('shows a member-safe message when an upload fails and does not use up a slot', async () => {
    mockPick.mockResolvedValue(pickedAssets(1));
    const upload = jest
      .fn<PhotosClient['upload']>()
      .mockRejectedValue(
        new PhotosApiError('too_big', 'That photo is too big. Please choose one under 5 MB.'),
      );
    await renderWith(upload);

    await fireEvent.press(screen.getByRole('button', { name: 'Choose photos' }));

    await waitFor(() =>
      expect(screen.getByText('That photo is too big. Please choose one under 5 MB.')).toBeTruthy(),
    );
    expect(screen.getByLabelText('Photo 1: Not uploaded')).toBeTruthy();
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Choose photos' }).props.accessibilityState,
      ).toEqual(expect.objectContaining({ disabled: false }));
    });
  });

  it('signs the member out when the session has expired', async () => {
    mockPick.mockResolvedValue(pickedAssets(1));
    const upload = jest
      .fn<PhotosClient['upload']>()
      .mockRejectedValue(new PhotosApiError('session_expired', 'Please sign in again.'));
    await renderWith(upload);

    await fireEvent.press(screen.getByRole('button', { name: 'Choose photos' }));

    await waitFor(() => expect(getSession()).toBeNull());
  });

  it('does nothing when the member cancels the picker', async () => {
    mockPick.mockResolvedValue({ canceled: true, assets: null });
    const upload = jest.fn<PhotosClient['upload']>();
    await renderWith(upload);

    await fireEvent.press(screen.getByRole('button', { name: 'Choose photos' }));

    await waitFor(() => expect(mockPick).toHaveBeenCalled());
    expect(upload).not.toHaveBeenCalled();
  });

  it('asks for a mobile number first when there is no member session', async () => {
    setSession(null);
    await renderWith(jest.fn<PhotosClient['upload']>());

    expect(screen.getByRole('header', { name: 'Let us start again' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Choose photos' })).toBeNull();
  });
});
