import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { MeResponse } from '@uk-dating-app/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { ProfileApiError, type ProfileClient } from '../src/api/profile-client';
import { ProfileClientProvider } from '../src/api/profile-client-context';
import { getSession, setSession } from '../src/auth/session';
import ProfileScreen from '../app/profile';

// The first test compiles the screen and its React Native components, which takes over the default
// 5 seconds on a busy CI runner.
jest.setTimeout(30000);

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));

const baseProfile = {
  displayName: 'Sam',
  bio: 'Climber and tea drinker',
  goal: 'long-term' as const,
  prompts: [],
  interests: [],
  availability: [],
  visibility: { gender: 'only_me' as const, orientation: 'only_me' as const },
  gender: null,
  orientation: null,
};
const existing: MeResponse = { id: 'm1', status: 'verified', profile: baseProfile };
const newMember: MeResponse = { id: 'm1', status: 'pending', profile: null };

async function renderWith(
  load: ProfileClient['load'],
  save: ProfileClient['save'] = jest.fn<ProfileClient['save']>().mockResolvedValue(existing),
): Promise<void> {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ProfileClientProvider client={{ load, save }}>{children}</ProfileClientProvider>
  );
  await render(<ProfileScreen />, { wrapper });
  await screen.findByRole('button', { name: 'Save' });
}

const loading = (me: MeResponse) => jest.fn<ProfileClient['load']>().mockResolvedValue(me);

describe('ProfileScreen', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    setSession({ outcome: 'member', token: 'member-token' });
  });

  it('labels every control for screen readers and shows what is saved', async () => {
    await renderWith(loading(existing));

    expect(screen.getByRole('header', { name: 'Your profile' })).toBeTruthy();
    expect(screen.getByLabelText('Your name').props.value).toBe('Sam');
    expect(screen.getByLabelText('About you').props.value).toBe('Climber and tea drinker');
    for (const label of [
      'A long-term relationship',
      'Something short-term',
      'Friendship first',
      'Not sure yet',
    ]) {
      expect(screen.getByRole('radio', { name: label })).toBeTruthy();
    }
    expect(
      screen.getByRole('radio', { name: 'A long-term relationship' }).props.accessibilityState
        .checked,
    ).toBe(true);
  });

  it('starts empty for a member with no profile and refuses to save without a goal', async () => {
    const save = jest.fn<ProfileClient['save']>();
    await renderWith(loading(newMember), save);
    await fireEvent.changeText(screen.getByLabelText('Your name'), 'Alex');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Choose what you are looking for.')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });

  it('refuses a blank name before anything is sent', async () => {
    const save = jest.fn<ProfileClient['save']>();
    await renderWith(loading(existing), save);
    await fireEvent.changeText(screen.getByLabelText('Your name'), '   ');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Enter the name you would like to be shown.')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });

  it('saves the name, bio and goal under the member token and confirms', async () => {
    const save = jest.fn<ProfileClient['save']>().mockResolvedValue(existing);
    await renderWith(loading(newMember), save);
    await fireEvent.changeText(screen.getByLabelText('Your name'), ' Sam ');
    await fireEvent.changeText(screen.getByLabelText('About you'), '');
    await fireEvent.press(screen.getByRole('radio', { name: 'Friendship first' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Your profile is saved.')).toBeTruthy();
    expect(save).toHaveBeenCalledWith('member-token', {
      displayName: 'Sam',
      bio: null,
      goal: 'friendship-first',
    });
  });

  it('shows an alert and keeps what was typed when saving fails', async () => {
    const save = jest
      .fn<ProfileClient['save']>()
      .mockRejectedValue(new ProfileApiError('unavailable', 'We could not save your profile.'));
    await renderWith(loading(existing), save);
    await fireEvent.changeText(screen.getByLabelText('Your name'), 'Samantha');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('We could not save your profile.')).toBeTruthy();
    expect(screen.getByLabelText('Your name').props.value).toBe('Samantha');
    expect(screen.queryByText('Your profile is saved.')).toBeNull();
  });

  it('forgets an expired session when saving', async () => {
    const save = jest
      .fn<ProfileClient['save']>()
      .mockRejectedValue(new ProfileApiError('session_expired', 'Please sign in again.'));
    await renderWith(loading(existing), save);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Please sign in again.')).toBeTruthy();
    expect(getSession()).toBeNull();
  });

  it('offers to try again when the profile cannot be loaded', async () => {
    const load = jest
      .fn<ProfileClient['load']>()
      .mockRejectedValueOnce(new ProfileApiError('unavailable', 'We could not load your profile.'))
      .mockResolvedValue(existing);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ProfileClientProvider client={{ load, save: jest.fn<ProfileClient['save']>() }}>
        {children}
      </ProfileClientProvider>
    );
    await render(<ProfileScreen />, { wrapper });

    expect(await screen.findByRole('alert')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByLabelText('Your name').props.value).toBe('Sam'));
  });

  it('sends a signed-out visitor to the phone screen without loading anything', async () => {
    setSession(null);
    const load = loading(existing);
    await render(<ProfileScreen />, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ProfileClientProvider client={{ load, save: jest.fn<ProfileClient['save']>() }}>
          {children}
        </ProfileClientProvider>
      ),
    });

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/phone'));
    expect(load).not.toHaveBeenCalled();
  });
});
