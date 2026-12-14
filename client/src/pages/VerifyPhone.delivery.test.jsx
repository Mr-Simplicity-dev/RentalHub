import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { fireEvent, getByRole, queryByRole } from '@testing-library/dom';
import { expect, it, vi } from 'vitest';
import api from '../services/api';
import VerifyPhone from './VerifyPhone';

vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: { phone: '+2348030000001' } }) }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key, fallback) => fallback ?? key }) }));

it('updates SMS delivery from pending to delivered without a button', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  vi.useFakeTimers();
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  api.post.mockResolvedValue({ data: { success: true } });
  api.get.mockResolvedValue({ data: { data: { status: 'delivered' } } });
  try {
    await act(async () => root.render(<VerifyPhone />));
    const send = [...host.querySelectorAll('button')].find(button => /send/.test(button.textContent));
    expect(send).toBeDefined();
    await act(async () => fireEvent.click(send));
    expect(getByRole(host, 'status').textContent).toContain('SMS delivery pending');
    expect(queryByRole(host, 'button', { name: 'Check delivery' })).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(api.get).toHaveBeenCalledWith('/auth/phone-otp-delivery');
    expect(getByRole(host, 'status').textContent).toContain('SMS delivered');
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(api.get).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.restoreAllMocks();
    host.remove();
  }
});
