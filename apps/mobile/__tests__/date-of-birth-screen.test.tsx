import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AuthApiError, type AuthClient } from '../src/api/auth-client';
import { AuthClientProvider } from '../src/api/auth-client-context';
import { parseUkDateOfBirth } from '../src/auth/date-of-birth';
import { getSession, setSession } from '../src/auth/session';
import DateOfBirthScreen from '../app/(auth)/date-of-birth';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));

function fakeClient(signUp: AuthClient['signUp']): AuthClient {
  return {
    requestCode: jest.fn<AuthClient['requestCode']>(),
    verifyCode: jest.fn<AuthClient['verifyCode']>(),
    signUp,
  };
}

async function renderWith(client: AuthClient): Promise<void> {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthClientProvider client={client}>{children}</AuthClientProvider>
  );
  await render(<DateOfBirthScreen />, { wrapper });
}

async function enterAndContinue(text: string): Promise<void> {
  await fireEvent.changeText(screen.getByLabelText('Date of birth'), text);
  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
}

describe('parseUkDateOfBirth', () => {
  it('reads DD/MM/YYYY into YYYY-MM-DD', () => {
    expect(parseUkDateOfBirth('31/01/1990')).toBe('1990-01-31');
    expect(parseUkDateOfBirth(' 5-3-1990 ')).toBe('1990-03-05');
  });

  it('rejects anything else', () => {
    expect(parseUkDateOfBirth('1990-01-31')).toBeNull();
    expect(parseUkDateOfBirth('31/01/90')).toBeNull();
    expect(parseUkDateOfBirth('')).toBeNull();
  });
});

describe('DateOfBirthScreen', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    setSession({ outcome: 'signup', token: 'signup-token' });
  });

  it('labels every control for screen readers', async () => {
    await renderWith(fakeClient(jest.fn<AuthClient['signUp']>()));

    expect(screen.getByRole('header', { name: 'When were you born?' })).toBeTruthy();
    expect(screen.getByLabelText('Date of birth')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
  });

  it('creates the account, keeps the member token and moves to consent', async () => {
    const signUp = jest
      .fn<AuthClient['signUp']>()
      .mockResolvedValue({ token: 'member-token', expiresInSeconds: 3600 });
    await renderWith(fakeClient(signUp));

    await enterAndContinue('31/01/1990');

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/consent'));
    expect(signUp).toHaveBeenCalledWith('signup-token', '1990-01-31');
    expect(getSession()).toEqual({ outcome: 'member', token: 'member-token' });
  });

  it('explains the format without calling the API', async () => {
    const signUp = jest.fn<AuthClient['signUp']>();
    await renderWith(fakeClient(signUp));

    await enterAndContinue('1990');

    expect(await screen.findByRole('alert', { name: /DD\/MM\/YYYY/ })).toBeTruthy();
    expect(signUp).not.toHaveBeenCalled();
  });

  it('shows the under-18 refusal and does not move on', async () => {
    const signUp = jest
      .fn<AuthClient['signUp']>()
      .mockRejectedValue(new AuthApiError('refused', 'You must be 18 or over to use this app.'));
    await renderWith(fakeClient(signUp));

    await enterAndContinue('01/01/2012');

    expect(
      await screen.findByRole('alert', { name: 'You must be 18 or over to use this app.' }),
    ).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(getSession()).toEqual({ outcome: 'signup', token: 'signup-token' });
  });

  it('drops an expired sign-up session', async () => {
    const signUp = jest
      .fn<AuthClient['signUp']>()
      .mockRejectedValue(new AuthApiError('session_expired', 'Your sign-up has timed out.'));
    await renderWith(fakeClient(signUp));

    await enterAndContinue('31/01/1990');

    expect(await screen.findByRole('alert', { name: /timed out/ })).toBeTruthy();
    expect(getSession()).toBeNull();
  });

  it('sends someone without a sign-up session back to the phone screen', async () => {
    setSession(null);
    await renderWith(fakeClient(jest.fn<AuthClient['signUp']>()));

    await fireEvent.press(screen.getByRole('button', { name: 'Enter mobile number' }));

    expect(mockReplace).toHaveBeenCalledWith('/phone');
  });
});
