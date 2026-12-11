import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AuthApiError, type AuthClient } from '../src/api/auth-client';
import { AuthClientProvider } from '../src/api/auth-client-context';
import { getPendingPhone, setPendingPhone } from '../src/auth/pending-sign-in';
import { getSession, setSession } from '../src/auth/session';
import CodeScreen from '../app/(auth)/code';
import DateOfBirthScreen from '../app/(auth)/date-of-birth';
import ConsentScreen from '../app/consent';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));

function fakeClient(overrides: Partial<AuthClient>): AuthClient {
  return {
    requestCode: jest.fn<AuthClient['requestCode']>(),
    verifyCode: jest.fn<AuthClient['verifyCode']>(),
    signUp: jest.fn<AuthClient['signUp']>(),
    ...overrides,
  };
}

async function renderWith(client: AuthClient): Promise<void> {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthClientProvider client={client}>{children}</AuthClientProvider>
  );
  await render(<CodeScreen />, { wrapper });
}

describe('CodeScreen', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    setPendingPhone('07700 900123');
    setSession(null);
  });

  it('labels every control for screen readers', async () => {
    await renderWith(fakeClient({}));

    expect(screen.getByRole('header', { name: 'Enter your code' })).toBeTruthy();
    expect(screen.getByLabelText('6-digit code')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Check code' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeTruthy();
  });

  it('sends a new number to the date of birth screen with a sign-up session', async () => {
    const verifyCode = jest
      .fn<AuthClient['verifyCode']>()
      .mockResolvedValue({ outcome: 'signup', token: 'signup-token', expiresInSeconds: 900 });
    await renderWith(fakeClient({ verifyCode }));

    await fireEvent.changeText(screen.getByLabelText('6-digit code'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: 'Check code' }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/date-of-birth'));
    expect(verifyCode).toHaveBeenCalledWith('07700 900123', '123456');
    expect(getSession()).toEqual({ outcome: 'signup', token: 'signup-token' });
    expect(getPendingPhone()).toBeNull();
  });

  it('sends an existing member to the consent step, which is a real route', async () => {
    const verifyCode = jest
      .fn<AuthClient['verifyCode']>()
      .mockResolvedValue({ outcome: 'member', token: 'member-token', expiresInSeconds: 3600 });
    await renderWith(fakeClient({ verifyCode }));

    await fireEvent.changeText(screen.getByLabelText('6-digit code'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: 'Check code' }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/consent'));
    expect(getSession()).toEqual({ outcome: 'member', token: 'member-token' });
  });

  it('only navigates to screens that exist', () => {
    // Expo Router maps each file under app/ to a route, so these imports fail if a route is missing.
    expect(ConsentScreen).toBeDefined();
    expect(DateOfBirthScreen).toBeDefined();
  });

  it('shows a wrong or expired code as an alert and keeps the number for another try', async () => {
    const verifyCode = jest
      .fn<AuthClient['verifyCode']>()
      .mockRejectedValue(
        new AuthApiError('wrong_code', 'That code is not right or has expired. Please try again.'),
      );
    await renderWith(fakeClient({ verifyCode }));

    await fireEvent.changeText(screen.getByLabelText('6-digit code'), '000000');
    await fireEvent.press(screen.getByRole('button', { name: 'Check code' }));

    expect(
      await screen.findByRole('alert', {
        name: 'That code is not right or has expired. Please try again.',
      }),
    ).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(getSession()).toBeNull();
    expect(getPendingPhone()).toBe('07700 900123');
  });

  it('shows the rate limit message', async () => {
    const verifyCode = jest
      .fn<AuthClient['verifyCode']>()
      .mockRejectedValue(
        new AuthApiError(
          'rate_limited',
          'You have tried too many times. Please wait a few minutes and try again.',
          300,
        ),
      );
    await renderWith(fakeClient({ verifyCode }));

    await fireEvent.changeText(screen.getByLabelText('6-digit code'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: 'Check code' }));

    expect(await screen.findByRole('alert', { name: /too many times/ })).toBeTruthy();
  });

  it('asks for a new code, clears the box and confirms it', async () => {
    const requestCode = jest
      .fn<AuthClient['requestCode']>()
      .mockResolvedValue({ expiresInSeconds: 600 });
    await renderWith(fakeClient({ requestCode }));

    await fireEvent.changeText(screen.getByLabelText('6-digit code'), '123');
    await fireEvent.press(screen.getByRole('button', { name: 'Send a new code' }));

    expect(await screen.findByText('We have sent you a new code.')).toBeTruthy();
    expect(requestCode).toHaveBeenCalledWith('07700 900123');
    expect(screen.getByLabelText('6-digit code').props.value).toBe('');
  });

  it('shows the error when a new code cannot be sent', async () => {
    const requestCode = jest
      .fn<AuthClient['requestCode']>()
      .mockRejectedValue(
        new AuthApiError(
          'unavailable',
          'We could not reach the service. Check your connection and try again.',
        ),
      );
    await renderWith(fakeClient({ requestCode }));

    await fireEvent.press(screen.getByRole('button', { name: 'Send a new code' }));

    expect(await screen.findByRole('alert', { name: /could not reach the service/ })).toBeTruthy();
  });

  it('asks for the number again if it is not held in memory', async () => {
    setPendingPhone(null);
    await renderWith(fakeClient({}));

    await fireEvent.press(screen.getByRole('button', { name: 'Enter mobile number' }));

    expect(mockReplace).toHaveBeenCalledWith('/phone');
  });
});
