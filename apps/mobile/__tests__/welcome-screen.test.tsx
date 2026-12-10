import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import WelcomeScreen from '../app/index';

describe('WelcomeScreen', () => {
  it('shows an accessible welcome heading', async () => {
    await render(<WelcomeScreen />);

    expect(screen.getByRole('header', { name: 'Welcome' })).toBeTruthy();
  });
});
