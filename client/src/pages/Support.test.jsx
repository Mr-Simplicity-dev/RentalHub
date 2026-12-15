import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { fireEvent, within } from '@testing-library/dom';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import '../i18n';
import Support from './Support';
import api from '../services/api';

const { session } = vi.hoisted(() => ({ session: { user: null, loading: false } }));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => session }));
vi.mock('../hooks/useSocket', () => ({ useSocket: () => ({ socket: null }) }));
vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../components/common/SupportContactForms', () => ({ default: () => null }));
vi.mock('../components/common/DisputeHandoverPanel', () => ({ default: () => null }));

let container, root;
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  session.user = null;
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: { data: [] } });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const mount = () => act(async () => root.render(<MemoryRouter><Support /></MemoryRouter>));

test('guests can sign in or open WhatsApp without requesting private ticket history', async () => {
  await mount();
  const screen = within(container);
  expect(screen.getByRole('link', { name: /sign in/i }).getAttribute('href')).toBe('/login');
  expect(screen.getByRole('button', { name: /whatsapp/i })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /new ticket/i })).toBeNull();
  expect(api.get).not.toHaveBeenCalled();
});

test('a signed-in customer can open the ticket form with readable labels', async () => {
  session.user = { id: 7, user_type: 'tenant' };
  await mount();
  const screen = within(container);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /new ticket/i })));
  expect(api.get).toHaveBeenCalledWith('/support/tickets/my');
  expect(screen.getByRole('textbox', { name: /subject/i })).toBeTruthy();
  expect(screen.getByRole('button', { name: /submit ticket/i })).toBeTruthy();
  expect(api.post).not.toHaveBeenCalled();
  expect(container.textContent).not.toMatch(/support\.[a-z_]+/);
});
