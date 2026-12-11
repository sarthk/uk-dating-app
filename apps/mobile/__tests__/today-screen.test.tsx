import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import {
  DailyMatchesApiError,
  type DailyMatches,
  type DailyMatchesClient,
} from '../src/api/daily-matches-client';
import { DailyMatchesClientProvider } from '../src/api/daily-matches-client-context';
import { getSession, setSession } from '../src/auth/session';
import TodayScreen from '../app/today';

// The first test compiles the screen and its React Native components, which takes over the default
// 5 seconds on a busy CI runner.
jest.setTimeout(30000);

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn() }),
}));

const batch: DailyMatches = {
  date: '2026-12-11',
  matches: [
    {
      id: 'u1',
      displayName: 'Sam',
      age: 31,
      bio: 'Fell runner.',
      goal: 'relationship',
      interests: ['hiking', 'cooking'],
      photos: ['https://photos.test/sam.jpg'],
      reason: 'You both love hiking.',
    },
    {
      id: 'u2',
      displayName: 'Alex',
      age: 29,
      bio: null,
      goal: 'relationship',
      interests: [],
      photos: [],
      reason: 'You both live in Leeds.',
    },
  ],
};

async function renderWith(today: DailyMatchesClient['today']): Promise<void> {
  await render(<TodayScreen />, {
    wrapper: ({ children }) => (
      <DailyMatchesClientProvider client={{ today }}>{children}</DailyMatchesClientProvider>
    ),
  });
}

describe('TodayScreen', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    setSession({ outcome: 'member', token: 'member-token' });
  });

  it('shows every card with its reason', async () => {
    const today = jest.fn<DailyMatchesClient['today']>().mockResolvedValue(batch);
    await renderWith(today);

    expect(await screen.findByText('Sam, 31')).toBeTruthy();
    expect(screen.getByText('You both love hiking.')).toBeTruthy();
    expect(screen.getByText('Alex, 29')).toBeTruthy();
    expect(screen.getByText('You both live in Leeds.')).toBeTruthy();
    expect(screen.getByLabelText('Photo of Sam')).toBeTruthy();
    expect(screen.queryByLabelText('Photo of Alex')).toBeNull();
    expect(today).toHaveBeenCalledWith('member-token');
  });

  it('says so when there are no matches today', async () => {
    await renderWith(
      jest.fn<DailyMatchesClient['today']>().mockResolvedValue({ date: 'd', matches: [] }),
    );
    expect(await screen.findByText(/No matches for you today/)).toBeTruthy();
  });

  it('shows the error and retries', async () => {
    const today = jest
      .fn<DailyMatchesClient['today']>()
      .mockRejectedValueOnce(
        new DailyMatchesApiError('unavailable', 'We could not reach the service.'),
      )
      .mockResolvedValueOnce(batch);
    await renderWith(today);

    expect(await screen.findByText('We could not reach the service.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Sam, 31')).toBeTruthy();
    expect(today).toHaveBeenCalledTimes(2);
  });

  it('clears the session when it has expired', async () => {
    const today = jest
      .fn<DailyMatchesClient['today']>()
      .mockRejectedValue(new DailyMatchesApiError('session_expired', 'Please sign in again.'));
    await renderWith(today);

    expect(await screen.findByText('Please sign in again.')).toBeTruthy();
    expect(getSession()).toBeNull();
  });

  it('sends signed-out visitors to sign in without asking the API', async () => {
    setSession(null);
    const today = jest.fn<DailyMatchesClient['today']>();
    await renderWith(today);

    expect(mockReplace).toHaveBeenCalledWith('/phone');
    expect(today).not.toHaveBeenCalled();
  });
});
