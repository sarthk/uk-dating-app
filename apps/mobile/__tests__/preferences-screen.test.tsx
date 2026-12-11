import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DEFAULT_PREFERENCES, type Preferences } from '@uk-dating-app/shared';
import { PreferencesApiError, type PreferencesClient } from '../src/api/preferences-client';
import { PreferencesClientProvider } from '../src/api/preferences-client-context';
import { getSession, setSession } from '../src/auth/session';
import PreferencesScreen from '../app/preferences';

// The first test compiles the screen and its React Native components, which takes over the default
// 5 seconds on a busy CI runner.
jest.setTimeout(30000);

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

const existing: Preferences = {
  ageMin: 28,
  ageMax: 40,
  distanceKm: 15,
  goals: ['long-term'],
  dealbreakers: ['no-shared-availability'],
};

const loading = (preferences: Preferences) =>
  jest.fn<PreferencesClient['load']>().mockResolvedValue(preferences);

async function renderWith(
  load: PreferencesClient['load'],
  save: PreferencesClient['save'] = jest
    .fn<PreferencesClient['save']>()
    .mockResolvedValue(existing),
): Promise<void> {
  await render(<PreferencesScreen />, {
    wrapper: ({ children }) => (
      <PreferencesClientProvider client={{ load, save }}>{children}</PreferencesClientProvider>
    ),
  });
  await screen.findByRole('button', { name: 'Save' });
}

describe('PreferencesScreen', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    setSession({ outcome: 'member', token: 'member-token' });
  });

  it('labels every control and shows what is saved', async () => {
    const load = loading(existing);
    await renderWith(load);

    expect(load).toHaveBeenCalledWith('member-token');
    expect(screen.getByRole('header', { name: 'Your preferences' })).toBeTruthy();
    expect(screen.getByLabelText('Youngest age').props.value).toBe('28');
    expect(screen.getByLabelText('Oldest age').props.value).toBe('40');
    expect(screen.getByLabelText('Distance in miles').props.value).toBe('9');
    expect(screen.getByText('From')).toBeTruthy();
    expect(screen.getByText('To')).toBeTruthy();
    expect(
      screen.getByRole('checkbox', { name: 'A long-term relationship' }).props.accessibilityState
        .checked,
    ).toBe(true);
    expect(
      screen.getByRole('checkbox', { name: 'Something short-term' }).props.accessibilityState
        .checked,
    ).toBe(false);
    expect(screen.queryByText('We are looking for different things')).toBeNull();
  });

  it('sends the whole set the member chose', async () => {
    const save = jest.fn<PreferencesClient['save']>().mockResolvedValue(existing);
    await renderWith(loading(DEFAULT_PREFERENCES), save);

    await fireEvent.changeText(screen.getByLabelText('Youngest age'), '30');
    await fireEvent.changeText(screen.getByLabelText('Oldest age'), '45');
    await fireEvent.changeText(screen.getByLabelText('Distance in miles'), '12');
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Friendship first' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'We share no interests' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(save).toHaveBeenCalledWith('member-token', {
      ageMin: 30,
      ageMax: 45,
      distanceKm: 19,
      goals: ['friendship-first'],
      dealbreakers: ['no-shared-interests'],
    });
    expect(await screen.findByText('Your preferences are saved.')).toBeTruthy();
  });

  it.each([
    ['Youngest age', '17', 'The youngest age is 18.'],
    ['Distance in miles', '63', 'Enter a whole number of miles from 1 to 62.'],
    ['Distance in miles', '0', 'Enter a whole number of miles from 1 to 62.'],
    ['Distance in miles', '', 'Enter a whole number of miles from 1 to 62.'],
    ['Oldest age', '', 'Enter an age.'],
  ])('shows the reason and sends nothing when %s is %p', async (label, value, message) => {
    const save = jest.fn<PreferencesClient['save']>();
    await renderWith(loading(existing), save);

    await fireEvent.changeText(screen.getByLabelText(label), value);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(message)).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });

  it('refuses an oldest age below the youngest', async () => {
    const save = jest.fn<PreferencesClient['save']>();
    await renderWith(loading(existing), save);

    await fireEvent.changeText(screen.getByLabelText('Oldest age'), '25');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText('The oldest age cannot be lower than the youngest.'),
    ).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });

  it('shows the API message when saving fails', async () => {
    const save = jest
      .fn<PreferencesClient['save']>()
      .mockRejectedValue(
        new PreferencesApiError('unavailable', 'We could not save your preferences just now.'),
      );
    await renderWith(loading(existing), save);

    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('We could not save your preferences just now.')).toBeTruthy();
    expect(screen.queryByText('Your preferences are saved.')).toBeNull();
  });

  it('offers to try again when loading fails', async () => {
    const load = jest
      .fn<PreferencesClient['load']>()
      .mockRejectedValueOnce(new PreferencesApiError('unavailable', 'Could not load.'))
      .mockResolvedValue(existing);
    await render(<PreferencesScreen />, {
      wrapper: ({ children }) => (
        <PreferencesClientProvider client={{ load, save: jest.fn<PreferencesClient['save']>() }}>
          {children}
        </PreferencesClientProvider>
      ),
    });

    expect(await screen.findByText('Could not load.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Youngest age')).toBeTruthy();
  });

  it('signs the member out when the session has expired', async () => {
    const save = jest
      .fn<PreferencesClient['save']>()
      .mockRejectedValue(new PreferencesApiError('session_expired', 'Please sign in again.'));
    await renderWith(loading(existing), save);

    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Please sign in again.')).toBeTruthy();
    expect(getSession()).toBeNull();
  });

  it('sends a signed-out visitor to the phone screen', async () => {
    setSession(null);
    const load = loading(existing);
    await render(<PreferencesScreen />, {
      wrapper: ({ children }) => (
        <PreferencesClientProvider client={{ load, save: jest.fn<PreferencesClient['save']>() }}>
          {children}
        </PreferencesClientProvider>
      ),
    });

    expect(mockReplace).toHaveBeenCalledWith('/phone');
    expect(load).not.toHaveBeenCalled();
  });
});
