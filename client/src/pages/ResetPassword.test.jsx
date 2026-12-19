import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { within } from '@testing-library/dom';
import ResetPassword from './ResetPassword';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key, options) => options?.defaultValue || key }),
}));
vi.mock('../components/common/TurnstileWidget', () => ({
  default: () => <div data-testid="turnstile" />,
}));
vi.mock('../services/api', () => ({ default: { post: vi.fn() } }));

let root;
let container;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(
    <MemoryRouter initialEntries={['/reset-password/sample-token']}>
      <Routes>
        <Route path="/reset-password/:token" element={<ResetPassword />} />
      </Routes>
    </MemoryRouter>
  ));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

test('new password eye toggle preserves value and does not submit', () => {
  const input = container.querySelector('input[autocomplete="new-password"]');
  expect(input.type).toBe('password');
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'SamplePass1!');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const show = within(container).getByRole('button', { name: 'Show new password' });
  expect(show.type).toBe('button');
  expect(show.getAttribute('aria-pressed')).toBe('false');
  act(() => show.click());
  expect(input.type).toBe('text');
  expect(input.value).toBe('SamplePass1!');
  const hide = within(container).getByRole('button', { name: 'Hide new password' });
  expect(hide.getAttribute('aria-pressed')).toBe('true');
  act(() => hide.click());
  expect(input.type).toBe('password');
  expect(input.value).toBe('SamplePass1!');
});
