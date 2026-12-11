import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { MeetingPreference } from '@uk-dating-app/shared';
import {
  MeetingPreferenceApiError,
  type MeetingPreferenceClient,
} from '../src/api/meeting-preference-client';
import { MeetingPreferenceClientProvider } from '../src/api/meeting-preference-client-context';
import { getSession, setSession } from '../src/auth/session';
import MeetingPreferenceScreen from '../app/meeting-preference';

// The first test compiles the screen and its React Native components, which takes over the default
// 5 seconds on a busy CI runner.
jest.setTimeout(30000);

const mockReplace = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush }),
}));

const existing: MeetingPreference = { category: 'woman', wantToMeet: ['man'] };

async function renderWith(
  load: MeetingPreferenceClient['load'],
  save: MeetingPreferenceClient['save'] = jest
    .fn<MeetingPreferenceClient['save']>()
    .mockResolvedValue(existing),
): Promise<void> {
  await render(<MeetingPreferenceScreen />, {
    wrapper: ({ children }) => (
      <MeetingPreferenceClientProvider client={{ load, save }}>
        {children}
      </MeetingPreferenceClientProvider>
    ),
  });
  await screen.findByRole('button', { name: 'Save' });
}

const notAnsweredYet = () => jest.fn<MeetingPreferenceClient['load']>().mockResolvedValue(null);

describe('MeetingPreferenceScreen', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    mockPush.mockClear();
    setSession({ outcome: 'member', token: 'member-token' });
  });

  it('labels every choice and shows what is saved', async () => {
    const load = jest.fn<MeetingPreferenceClient['load']>().mockResolvedValue(existing);
    await renderWith(load);

    expect(load).toHaveBeenCalledWith('member-token');
    expect(screen.getByRole('header', { name: 'Who you want to meet' })).toBeTruthy();
    expect(
      screen.getByRole('radio', { name: 'I am a woman' }).props.accessibilityState.checked,
    ).toBe(true);
    expect(screen.getByRole('radio', { name: 'I am a man' }).props.accessibilityState.checked).toBe(
      false,
    );
    expect(
      screen.getByRole('checkbox', { name: 'Meet a man' }).props.accessibilityState.checked,
    ).toBe(true);
    expect(
      screen.getByRole('checkbox', { name: 'Meet non-binary' }).props.accessibilityState.checked,
    ).toBe(false);
  });

  it('sends both answers the member chose', async () => {
    const save = jest.fn<MeetingPreferenceClient['save']>().mockResolvedValue(existing);
    await renderWith(notAnsweredYet(), save);

    await fireEvent.press(screen.getByRole('radio', { name: 'I am non-binary' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Meet a woman' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Meet non-binary' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(save).toHaveBeenCalledWith('member-token', {
      category: 'non-binary',
      wantToMeet: ['woman', 'non-binary'],
    });
    expect(await screen.findByText('Your answers are saved.')).toBeTruthy();
  });

  it('asks for both answers before sending anything', async () => {
    const save = jest.fn<MeetingPreferenceClient['save']>();
    await renderWith(notAnsweredYet(), save);

    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Choose which group you belong to.')).toBeTruthy();

    await fireEvent.press(screen.getByRole('radio', { name: 'I am a man' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Choose at least one group.')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });

  it('points to the consent screen when consent is missing', async () => {
    const save = jest
      .fn<MeetingPreferenceClient['save']>()
      .mockRejectedValue(
        new MeetingPreferenceApiError(
          'consent_needed',
          'Please agree to us storing your orientation first.',
        ),
      );
    await renderWith(notAnsweredYet(), save);

    await fireEvent.press(screen.getByRole('radio', { name: 'I am a man' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Meet a woman' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText('Please agree to us storing your orientation first.'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Review what you have agreed to' }));
    expect(mockPush).toHaveBeenCalledWith('/consent');
  });

  it('signs the member out when the session has expired', async () => {
    const save = jest
      .fn<MeetingPreferenceClient['save']>()
      .mockRejectedValue(new MeetingPreferenceApiError('session_expired', 'Please sign in again.'));
    await renderWith(notAnsweredYet(), save);

    await fireEvent.press(screen.getByRole('radio', { name: 'I am a man' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Meet a woman' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Please sign in again.')).toBeTruthy();
    expect(getSession()).toBeNull();
  });

  it('offers another go when the answers cannot be loaded', async () => {
    const load = jest
      .fn<MeetingPreferenceClient['load']>()
      .mockRejectedValueOnce(new MeetingPreferenceApiError('unavailable', 'Try later.'))
      .mockResolvedValueOnce(existing);
    await render(<MeetingPreferenceScreen />, {
      wrapper: ({ children }) => (
        <MeetingPreferenceClientProvider
          client={{ load, save: jest.fn<MeetingPreferenceClient['save']>() }}
        >
          {children}
        </MeetingPreferenceClientProvider>
      ),
    });

    expect(await screen.findByText('Try later.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it('sends a member who is not signed in to the phone screen', async () => {
    setSession(null);
    const load = notAnsweredYet();
    await render(<MeetingPreferenceScreen />, {
      wrapper: ({ children }) => (
        <MeetingPreferenceClientProvider
          client={{ load, save: jest.fn<MeetingPreferenceClient['save']>() }}
        >
          {children}
        </MeetingPreferenceClientProvider>
      ),
    });

    expect(mockReplace).toHaveBeenCalledWith('/phone');
    expect(load).not.toHaveBeenCalled();
  });
});
