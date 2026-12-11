import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AuthApiError, type AuthClient } from '../src/api/auth-client';
import { AuthClientProvider } from '../src/api/auth-client-context';
import { getPendingPhone, setPendingPhone } from '../src/auth/pending-sign-in';
import PhoneScreen from '../app/(auth)/phone';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

function fakeClient(requestCode: AuthClient['requestCode']): AuthClient {
  return {
    requestCode,
    verifyCode: jest.fn<AuthClient['verifyCode']>(),
    signUp: jest.fn<AuthClient['signUp']>(),
  };
}

async function renderWith(client: AuthClient): Promise<void> {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthClientProvider client={client}>{children}</AuthClientProvider>
  );
  await render(<PhoneScreen />, { wrapper });
}

describe('PhoneScreen', () => {
  beforeEach(() => {
    mockPush.mockClear();
    setPendingPhone(null);
  });

  it('labels every control for screen readers', async () => {
    await renderWith(fakeClient(jest.fn<AuthClient['requestCode']>()));

    expect(screen.getByRole('header', { name: 'What is your mobile number?' })).toBeTruthy();
    expect(screen.getByLabelText('Mobile number')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send code' })).toBeTruthy();
  });

  it('requests a code, remembers the number in memory and moves to the code screen', async () => {
    const requestCode = jest
      .fn<AuthClient['requestCode']>()
      .mockResolvedValue({ expiresInSeconds: 600 });
    await renderWith(fakeClient(requestCode));

    await fireEvent.changeText(screen.getByLabelText('Mobile number'), '07700 900123');
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/code'));
    expect(requestCode).toHaveBeenCalledWith('07700 900123');
    expect(getPendingPhone()).toBe('07700 900123');
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('shows the error as an alert and stays on the screen', async () => {
    const requestCode = jest
      .fn<AuthClient['requestCode']>()
      .mockRejectedValue(
        new AuthApiError('invalid_phone', 'Enter a UK mobile number, for example 07700 900123.'),
      );
    await renderWith(fakeClient(requestCode));

    await fireEvent.changeText(screen.getByLabelText('Mobile number'), '020 7946 0000');
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));

    expect(
      await screen.findByRole('alert', {
        name: 'Enter a UK mobile number, for example 07700 900123.',
      }),
    ).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
    expect(getPendingPhone()).toBeNull();
  });

  it('does not send twice while a code is being requested', async () => {
    let finish: (value: { expiresInSeconds: number }) => void = () => undefined;
    const requestCode = jest.fn<AuthClient['requestCode']>(
      () => new Promise((resolve) => (finish = resolve)),
    );
    await renderWith(fakeClient(requestCode));

    await fireEvent.changeText(screen.getByLabelText('Mobile number'), '07700 900123');
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));

    expect(requestCode).toHaveBeenCalledTimes(1);
    finish({ expiresInSeconds: 600 });
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
  });
});
