import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { VerificationApiError, type VerificationClient } from '../src/api/verification-client';
import { VerificationClientProvider } from '../src/api/verification-client-context';
import { clearConsent, getConsent, setConsent } from '../src/auth/consent';
import { getSession, setSession } from '../src/auth/session';
import FaceCheckScreen from '../app/face-check';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));

function fakeClient(startSession: VerificationClient['startSession']): VerificationClient {
  return { startSession };
}

async function renderWith(client: VerificationClient): Promise<void> {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <VerificationClientProvider client={client}>{children}</VerificationClientProvider>
  );
  await render(<FaceCheckScreen />, { wrapper });
}

const started = { sessionUrl: 'https://vendor.test/s/1', expiresInSeconds: 900 };

describe('FaceCheckScreen', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    clearConsent();
    setSession({ outcome: 'member', token: 'member-token' });
    setConsent({ gender: false, orientation: false, faceCheck: true });
  });

  it('labels the heading and the start button for screen readers', async () => {
    await renderWith(fakeClient(jest.fn<VerificationClient['startSession']>()));

    expect(screen.getByRole('header', { name: 'Your face check' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start face check' })).toBeTruthy();
  });

  it('starts a session with the member token, then shows the camera step and the result', async () => {
    const startSession = jest.fn<VerificationClient['startSession']>().mockResolvedValue(started);
    await renderWith(fakeClient(startSession));

    await fireEvent.press(screen.getByRole('button', { name: 'Start face check' }));
    await waitFor(() =>
      expect(screen.getByRole('header', { name: 'Take your selfie video' })).toBeTruthy(),
    );
    expect(startSession).toHaveBeenCalledWith('member-token');

    await fireEvent.press(screen.getByRole('button', { name: 'Finish face check' }));
    expect(screen.getByRole('header', { name: 'Thank you' })).toBeTruthy();
    expect(screen.getByText(/We are checking your result/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Set up your profile' }));
    expect(mockReplace).toHaveBeenCalledWith('/profile');
  });

  it('shows a member-safe error as an alert and lets them try again', async () => {
    const startSession = jest
      .fn<VerificationClient['startSession']>()
      .mockRejectedValueOnce(
        new VerificationApiError(
          'rate_limited',
          'You have started too many face checks. Please wait a while and try again.',
        ),
      )
      .mockResolvedValueOnce(started);
    await renderWith(fakeClient(startSession));

    await fireEvent.press(screen.getByRole('button', { name: 'Start face check' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/too many face checks/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Start face check' }));
    await waitFor(() =>
      expect(screen.getByRole('header', { name: 'Take your selfie video' })).toBeTruthy(),
    );
  });

  it('forgets an expired session and asks for the mobile number again', async () => {
    const startSession = jest
      .fn<VerificationClient['startSession']>()
      .mockRejectedValue(new VerificationApiError('session_expired', 'Please sign in again.'));
    await renderWith(fakeClient(startSession));

    await fireEvent.press(screen.getByRole('button', { name: 'Start face check' }));
    expect(await screen.findByRole('header', { name: 'Let us start again' })).toBeTruthy();
    expect(getSession()).toBeNull();
  });

  it('does not start a face check without consent and sends the member back to their choices', async () => {
    setConsent({ gender: true, orientation: true, faceCheck: false });
    const startSession = jest.fn<VerificationClient['startSession']>();
    await renderWith(fakeClient(startSession));

    expect(screen.getByRole('header', { name: 'Face check not agreed' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start face check' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Review my choices' }));

    expect(mockReplace).toHaveBeenCalledWith('/consent');
    expect(startSession).not.toHaveBeenCalled();
  });

  it('sends the member back to their choices when the server has no consent on record', async () => {
    const startSession = jest
      .fn<VerificationClient['startSession']>()
      .mockRejectedValue(new VerificationApiError('consent_required', 'We need your permission.'));
    await renderWith(fakeClient(startSession));

    await fireEvent.press(screen.getByRole('button', { name: 'Start face check' }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/consent'));
    expect(getConsent().faceCheck).toBe(false);
  });

  it('asks for the mobile number again when there is no member session', async () => {
    setSession(null);
    const startSession = jest.fn<VerificationClient['startSession']>();
    await renderWith(fakeClient(startSession));

    await fireEvent.press(screen.getByRole('button', { name: 'Enter mobile number' }));
    expect(mockReplace).toHaveBeenCalledWith('/phone');
    expect(startSession).not.toHaveBeenCalled();
  });
});
