import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { clearConsent, getConsent } from '../src/auth/consent';
import ConsentScreen from '../app/consent';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));

describe('ConsentScreen', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    clearConsent();
  });

  it('labels every control for screen readers', async () => {
    await render(<ConsentScreen />);

    expect(
      screen.getByRole('header', { name: 'Your choices about sensitive information' }),
    ).toBeTruthy();
    expect(screen.getByLabelText('I agree to you using your gender identity')).toBeTruthy();
    expect(screen.getByLabelText('I agree to you using your sexual orientation')).toBeTruthy();
    expect(screen.getByLabelText('I agree to you using a face check')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
  });

  it('starts with nothing agreed to and records that if the member continues', async () => {
    await render(<ConsentScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));

    expect(getConsent()).toEqual({ gender: false, orientation: false, faceCheck: false });
    expect(mockReplace).toHaveBeenCalledWith('/face-check');
  });

  it('records each choice separately', async () => {
    await render(<ConsentScreen />);
    await fireEvent(
      screen.getByLabelText('I agree to you using a face check'),
      'valueChange',
      true,
    );
    await fireEvent(
      screen.getByLabelText('I agree to you using your sexual orientation'),
      'valueChange',
      true,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));

    expect(getConsent()).toEqual({ gender: false, orientation: true, faceCheck: true });
  });

  it('warns that without a face check the member will not be shown to others', async () => {
    await render(<ConsentScreen />);
    expect(screen.getByText(/will not be shown to other members/)).toBeTruthy();

    await fireEvent(
      screen.getByLabelText('I agree to you using a face check'),
      'valueChange',
      true,
    );
    expect(screen.queryByText(/will not be shown to other members/)).toBeNull();
  });
});
