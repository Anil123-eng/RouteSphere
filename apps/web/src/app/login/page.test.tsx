import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import LoginPage from './page';

const { replace, login } = vi.hoisted(() => ({
  replace: vi.fn(),
  login: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn(), prefetch: vi.fn() }),
}));

vi.mock('@/lib/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth')>();
  return {
    ...actual,
    useAuth: () => ({
      user: null,
      loading: false,
      login,
      logout: vi.fn(),
      reload: vi.fn(),
    }),
  };
});

describe('LoginPage', () => {
  it('fills demo credentials and signs in', async () => {
    login.mockResolvedValue({ id: 'u1', email: 'dispatcher@routesphere.test', role: 'dispatcher' });
    render(<LoginPage />);

    await userEvent.click(screen.getByRole('button', { name: 'Driver' }));
    expect(screen.getByLabelText('Email address')).toHaveValue('driver@routesphere.test');

    await userEvent.click(screen.getByRole('button', { name: 'Dispatcher' }));
    await userEvent.click(screen.getByRole('button', { name: 'Login' }));

    expect(login).toHaveBeenCalledWith('dispatcher@routesphere.test', 'Password123!');
    expect(replace).toHaveBeenCalledWith('/dashboard');
  });
});
