import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { within } from '@testing-library/dom';
import InformationMessages, { installInformationMessages } from './InformationMessages';
import { informationQueue } from './informationMessages';

let root;
let container;
let toast;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  informationQueue.clearAll();
  toast = { success() {}, error() {}, info() {}, warn() {}, warning() {}, dismiss() {} };
  installInformationMessages(toast);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(
    <>
      <button type="button">Login</button>
      <InformationMessages />
    </>
  ));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

test('security check becomes a modal with Close, focus and Escape', () => {
  const login = within(container).getByRole('button', { name: 'Login' });
  login.focus();
  act(() => toast.error('Please complete the security check.', { importance: 'important' }));
  const dialog = within(container).getByRole('dialog');
  expect(dialog.textContent).toContain('Please complete the security check.');
  const close = within(dialog).getByRole('button', { name: 'Close' });
  act(() => vi.runOnlyPendingTimers());
  expect(document.activeElement).toBe(close);
  act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(within(container).queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(login);
});

test('ordinary error is a persistent closable card, not a modal', () => {
  act(() => toast.error('Failed to load properties.'));
  expect(within(container).queryByRole('dialog')).toBeNull();
  expect(container.textContent).toContain('Failed to load properties.');
  act(() => vi.advanceTimersByTime(10000));
  expect(container.textContent).toContain('Failed to load properties.');
  act(() => within(container).getByRole('button', { name: 'Close information' }).click());
  expect(container.textContent).not.toContain('Failed to load properties.');
});

test('success card disappears by itself after 2.5 seconds with no Close', () => {
  act(() => toast.success('Profile updated.'));
  expect(container.textContent).toContain('Profile updated.');
  expect(within(container).queryByRole('button', { name: /close/i })).toBeNull();
  act(() => vi.advanceTimersByTime(2499));
  expect(container.textContent).toContain('Profile updated.');
  act(() => vi.advanceTimersByTime(1));
  expect(container.textContent).not.toContain('Profile updated.');
});

test('identical rapid messages do not duplicate', () => {
  act(() => {
    toast.error('Failed to load properties.');
    toast.error('Failed to load properties.');
  });
  expect(within(container).getAllByRole('button', { name: 'Close information' })).toHaveLength(1);
});
