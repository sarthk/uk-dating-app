import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { ConsentApiError, type ConsentClient } from '../src/api/consent-client';
import { ConsentClientProvider } from '../src/api/consent-client-context';
import { clearConsent, getConsent } from '../src/auth/consent';
import { getSession, setSession } from '../src/auth/session';
import ConsentScreen from '../app/consent';

// The first test compiles the screen and its React Native components, which takes over the default
// 5 seconds on a busy CI runner.
jest.setTimeout(30000);

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));

const saved = {
  wordingVersion: 'v',
  gender: false,
  orientation: false,
  face_check: false,
};

const noConsent = { gender: false, orientation: false, faceCheck: false };
const okLoad = () => jest.fn<ConsentClient['load']>().mockResolvedValue(noConsent);

// Waits for the member's current choices to load, which is when the switches appear.
async function renderWith(
  save: ConsentClient['save'],
  load: ConsentClient['load'] = okLoad(),
): Promise<void> {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ConsentClientProvider client={{ save, load }}>{children}</ConsentClientProvider>
  );
  await render(<ConsentScreen />, { wrapper });
  await screen.findByRole('button', { name: 'Continue' });
}

const okSave = () => jest.fn<ConsentClient['save']>().mockResolvedValue(saved);
const toggle = (label: string) =>
  fireEvent(screen.getByLabelText(`I agree to you using ${label}`), 'valueChange', true);

describe('ConsentScreen', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    clearConsent();
    setSession({ outcome: 'member', token: 'member-token' });
  });

  it('labels every control for screen readers', async () => {
    await renderWith(okSave());

    expect(
      screen.getByRole('header', { name: 'Your choices about sensitive information' }),
    ).toBeTruthy();
    expect(screen.getByLabelText('I agree to you using your gender identity')).toBeTruthy();
    expect(screen.getByLabelText('I agree to you using your sexual orientation')).toBeTruthy();
    expect(screen.getByLabelText('I agree to you using a face check')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
  });

  it('says that the orientation consent covers who they want to meet', async () => {
    await renderWith(okSave());

    expect(screen.getByText(/who you want to meet/)).toBeTruthy();
  });

  it('does not promise a Settings screen that does not exist', async () => {
    await renderWith(okSave());
    expect(screen.queryByText(/in Settings/)).toBeNull();
  });

  it('sends nothing agreed to when the member agrees to nothing, then goes on', async () => {
    const save = okSave();
    await renderWith(save);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/face-check'));
    expect(save).toHaveBeenCalledWith('member-token', {
      gender: false,
      orientation: false,
      faceCheck: false,
    });
    expect(getConsent()).toEqual({ gender: false, orientation: false, faceCheck: false });
  });

  it('sends each choice separately to the API and keeps a local copy once saved', async () => {
    const save = okSave();
    await renderWith(save);
    await toggle('a face check');
    await toggle('your sexual orientation');
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/face-check'));
    expect(save).toHaveBeenCalledWith('member-token', {
      gender: false,
      orientation: true,
      faceCheck: true,
    });
    expect(getConsent()).toEqual({ gender: false, orientation: true, faceCheck: true });
  });

  it('stays on the screen, shows an alert and keeps no local consent when saving fails', async () => {
    const save = jest
      .fn<ConsentClient['save']>()
      .mockRejectedValue(new ConsentApiError('unavailable', 'We could not save your choices.'));
    await renderWith(save);
    await toggle('a face check');
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('We could not save your choices.')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(getConsent().faceCheck).toBe(false);
  });

  it('forgets an expired session', async () => {
    const save = jest
      .fn<ConsentClient['save']>()
      .mockRejectedValue(new ConsentApiError('session_expired', 'Please sign in again.'));
    await renderWith(save);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByText('Please sign in again.')).toBeTruthy();
    expect(getSession()).toBeNull();
  });

  it('asks for the mobile number again when there is no member session', async () => {
    setSession(null);
    const save = okSave();
    const load = okLoad();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ConsentClientProvider client={{ save, load }}>{children}</ConsentClientProvider>
    );
    await render(<ConsentScreen />, { wrapper });

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/phone'));
    expect(load).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('starts each switch from what the member already agreed to, and keeps it on Continue', async () => {
    const agreed = { gender: true, orientation: false, faceCheck: true };
    const save = okSave();
    const load = jest.fn<ConsentClient['load']>().mockResolvedValue(agreed);
    await renderWith(save, load);

    expect(load).toHaveBeenCalledWith('member-token');
    expect(screen.getByLabelText('I agree to you using your gender identity').props.value).toBe(
      true,
    );
    expect(screen.getByLabelText('I agree to you using your sexual orientation').props.value).toBe(
      false,
    );
    expect(screen.getByLabelText('I agree to you using a face check').props.value).toBe(true);
    expect(screen.queryByText(/will not be shown to other members/)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/face-check'));
    expect(save).toHaveBeenCalledWith('member-token', agreed);
  });

  it('starts every switch off for a member with no earlier choices', async () => {
    await renderWith(okSave());
    expect(screen.getByLabelText('I agree to you using your gender identity').props.value).toBe(
      false,
    );
    expect(screen.getByLabelText('I agree to you using a face check').props.value).toBe(false);
  });

  it('shows an error and a retry, never all-off switches, when the choices fail to load', async () => {
    const save = okSave();
    const load = jest
      .fn<ConsentClient['load']>()
      .mockRejectedValueOnce(new ConsentApiError('unavailable', 'We could not load your choices.'))
      .mockResolvedValueOnce({ gender: true, orientation: true, faceCheck: true });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ConsentClientProvider client={{ save, load }}>{children}</ConsentClientProvider>
    );
    await render(<ConsentScreen />, { wrapper });

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('We could not load your choices.')).toBeTruthy();
    expect(screen.queryByLabelText('I agree to you using a face check')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('button', { name: 'Continue' });
    expect(screen.getByLabelText('I agree to you using a face check').props.value).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it('warns that without a face check the member will not be shown to others', async () => {
    await renderWith(okSave());
    expect(screen.getByText(/will not be shown to other members/)).toBeTruthy();

    await toggle('a face check');
    expect(screen.queryByText(/will not be shown to other members/)).toBeNull();
  });
});
