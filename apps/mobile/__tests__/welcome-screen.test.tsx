import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import WelcomeScreen from '../app/index';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

describe('WelcomeScreen', () => {
  it('shows an accessible welcome heading', async () => {
    await render(<WelcomeScreen />);

    expect(screen.getByRole('header', { name: 'Welcome' })).toBeTruthy();
  });

  it('starts sign-in with a labelled button', async () => {
    await render(<WelcomeScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Get started' }));

    expect(mockPush).toHaveBeenCalledWith('/phone');
  });
});
