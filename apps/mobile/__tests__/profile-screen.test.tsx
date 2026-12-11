import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { MeResponse } from '@uk-dating-app/shared';
import type { ConsentChoices } from '../src/auth/consent';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import type { ConsentClient } from '../src/api/consent-client';
import { ConsentClientProvider } from '../src/api/consent-client-context';
import { ProfileApiError, type ProfileClient } from '../src/api/profile-client';
import { ProfileClientProvider } from '../src/api/profile-client-context';
import { getSession, setSession } from '../src/auth/session';
import ProfileScreen from '../app/profile';

// The first test compiles the screen and its React Native components, which takes over the default
// 5 seconds on a busy CI runner.
jest.setTimeout(30000);

const mockReplace = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush }),
}));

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

const noConsent: ConsentChoices = { gender: false, orientation: false, faceCheck: false };

function consentsOf(choices: ConsentChoices): ConsentClient {
  return {
    load: jest.fn<ConsentClient['load']>().mockResolvedValue(choices),
    save: jest.fn<ConsentClient['save']>(),
  };
}

function withClients(profile: ProfileClient, consents: ConsentClient = consentsOf(noConsent)) {
  return ({ children }: { children: ReactNode }) => (
    <ConsentClientProvider client={consents}>
      <ProfileClientProvider client={profile}>{children}</ProfileClientProvider>
    </ConsentClientProvider>
  );
}

async function renderWith(
  load: ProfileClient['load'],
  save: ProfileClient['save'] = jest.fn<ProfileClient['save']>().mockResolvedValue(existing),
  consents: ConsentClient = consentsOf(noConsent),
): Promise<void> {
  const wrapper = withClients({ load, save }, consents);
  await render(<ProfileScreen />, { wrapper });
  await screen.findByRole('button', { name: 'Save' });
}

const loading = (me: MeResponse) => jest.fn<ProfileClient['load']>().mockResolvedValue(me);

describe('ProfileScreen', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    mockPush.mockClear();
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

  it('says three approved photos are needed and leads to the photos screen', async () => {
    await renderWith(loading(existing));

    expect(screen.getByText(/at least 3 approved photos/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Add your photos' }));
    expect(mockPush).toHaveBeenCalledWith('/photos');
  });

  it('leads to the preferences screen', async () => {
    await renderWith(loading(existing));

    await fireEvent.press(screen.getByRole('button', { name: 'Set your preferences' }));
    expect(mockPush).toHaveBeenCalledWith('/preferences');
  });

  it('leads to the screen for who they want to meet', async () => {
    await renderWith(loading(existing));

    await fireEvent.press(screen.getByRole('button', { name: 'Say who you want to meet' }));
    expect(mockPush).toHaveBeenCalledWith('/meeting-preference');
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
      prompts: [],
      interests: [],
      availability: [],
    });
  });

  it('shows saved prompts, interests and free times with a label on each control', async () => {
    await renderWith(
      loading({
        ...existing,
        profile: {
          ...baseProfile,
          prompts: [{ question: 'My ideal first date is', answer: 'A walk in Roundhay Park' }],
          interests: ['climbing', 'tea'],
          availability: [{ day: 'sat', part: 'morning' }],
        },
      }),
    );

    expect(screen.getByLabelText('My ideal first date is').props.value).toBe(
      'A walk in Roundhay Park',
    );
    expect(screen.getByLabelText('I am happiest when').props.value).toBe('');
    expect(screen.getByLabelText('Interests').props.value).toBe('climbing, tea');
    expect(
      screen.getByRole('checkbox', { name: 'Saturday morning' }).props.accessibilityState.checked,
    ).toBe(true);
    expect(
      screen.getByRole('checkbox', { name: 'Sunday evening' }).props.accessibilityState.checked,
    ).toBe(false);
  });

  it('saves prompts, interests and free times as the API expects them', async () => {
    const save = jest.fn<ProfileClient['save']>().mockResolvedValue(existing);
    await renderWith(loading(existing), save);
    await fireEvent.changeText(screen.getByLabelText('I am happiest when'), ' by the canal ');
    await fireEvent.changeText(screen.getByLabelText('Interests'), 'climbing, , tea ,');
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Friday evening' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Monday morning' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Friday evening' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Sunday afternoon' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Your profile is saved.')).toBeTruthy();
    expect(save).toHaveBeenCalledWith('member-token', {
      displayName: 'Sam',
      bio: 'Climber and tea drinker',
      goal: 'long-term',
      prompts: [{ question: 'I am happiest when', answer: 'by the canal' }],
      interests: ['climbing', 'tea'],
      availability: [
        { day: 'mon', part: 'morning' },
        { day: 'sun', part: 'afternoon' },
      ],
    });
  });

  it('refuses more than three prompts, or a repeated interest, before anything is sent', async () => {
    const save = jest.fn<ProfileClient['save']>();
    await renderWith(loading(existing), save);
    for (const question of [
      'My ideal first date is',
      'I am happiest when',
      'I will always say yes to',
      'The best coffee in the city is',
    ]) {
      await fireEvent.changeText(screen.getByLabelText(question), 'Something');
    }
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Choose up to 3 prompts.')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('The best coffee in the city is'), '');
    await fireEvent.changeText(screen.getByLabelText('Interests'), 'Tea, tea');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('List each interest only once.')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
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
    const wrapper = withClients({ load, save: jest.fn<ProfileClient['save']>() });
    await render(<ProfileScreen />, { wrapper });

    expect(await screen.findByRole('alert')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByLabelText('Your name').props.value).toBe('Sam'));
  });

  it('labels each radio group with its question', async () => {
    const consents = consentsOf({ ...noConsent, gender: true, orientation: true });
    await renderWith(loading(existing), undefined, consents);

    expect(screen.getByLabelText('What are you looking for?')).toBeTruthy();
    expect(await screen.findAllByLabelText('Who can see this?')).toHaveLength(2);
  });

  it('tells a member whose account is not allowed the truth, not that consent is missing', async () => {
    const load = jest
      .fn<ProfileClient['load']>()
      .mockRejectedValue(
        new ProfileApiError('not_allowed', 'Your account cannot do that just now.'),
      );
    await render(<ProfileScreen />, {
      wrapper: withClients({ load, save: jest.fn<ProfileClient['save']>() }),
    });

    expect((await screen.findByRole('alert')).props.children).toMatch(/account cannot/);
  });

  it('sends a signed-out visitor to the phone screen without loading anything', async () => {
    setSession(null);
    const load = loading(existing);
    await render(<ProfileScreen />, {
      wrapper: withClients({ load, save: jest.fn<ProfileClient['save']>() }),
    });

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/phone'));
    expect(load).not.toHaveBeenCalled();
  });

  it('hides gender and orientation, and never sends them, without consent', async () => {
    const save = jest.fn<ProfileClient['save']>().mockResolvedValue(existing);
    await renderWith(loading(existing), save);

    expect(screen.queryByLabelText('Gender')).toBeNull();
    expect(screen.queryByLabelText('Sexual orientation')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Your profile is saved.');
    expect(save.mock.calls[0]?.[1]).not.toHaveProperty('gender');
    expect(save.mock.calls[0]?.[1]).not.toHaveProperty('orientation');
  });

  it('shows and saves each field the member has consented to, in their own words', async () => {
    const save = jest.fn<ProfileClient['save']>().mockResolvedValue(existing);
    const consents = consentsOf({ ...noConsent, gender: true });
    await renderWith(
      loading({ ...existing, profile: { ...baseProfile, gender: 'Non-binary' } }),
      save,
      consents,
    );

    expect(screen.getByLabelText('Gender').props.value).toBe('Non-binary');
    expect(screen.queryByLabelText('Sexual orientation')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Gender'), ' Woman ');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Your profile is saved.');
    expect(save.mock.calls[0]?.[1]).toMatchObject({ gender: 'Woman' });
    expect(save.mock.calls[0]?.[1]).not.toHaveProperty('orientation');
  });

  it('lets the member choose who sees each consented field, defaulting to only them', async () => {
    const save = jest.fn<ProfileClient['save']>().mockResolvedValue(existing);
    const consents = consentsOf({ ...noConsent, gender: true, orientation: true });
    await renderWith(
      loading({
        ...existing,
        profile: { ...baseProfile, visibility: { gender: 'only_me', orientation: 'matches' } },
      }),
      save,
      consents,
    );

    const radio = (name: string) => screen.getByRole('radio', { name });
    expect(radio('Gender visible to: Only me').props.accessibilityState.checked).toBe(true);
    expect(
      radio('Sexual orientation visible to: My matches').props.accessibilityState.checked,
    ).toBe(true);
    await fireEvent.press(radio('Gender visible to: Everyone'));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Your profile is saved.');
    expect(save.mock.calls[0]?.[1]).toMatchObject({
      visibility: { gender: 'everyone', orientation: 'matches' },
    });
  });

  it('shows no visibility choices, and sends none, without consent', async () => {
    const save = jest.fn<ProfileClient['save']>().mockResolvedValue(existing);
    await renderWith(loading(existing), save);

    expect(screen.queryByRole('radio', { name: /visible to/ })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Your profile is saved.');
    expect(save.mock.calls[0]?.[1]).not.toHaveProperty('visibility');
  });
});
