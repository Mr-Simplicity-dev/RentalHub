import React from 'react';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import { fireEvent, waitFor } from '@testing-library/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AuthenticatedPhotoPreview from './AuthenticatedPhotoPreview';
import api from '../../services/api';

vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));

let container;
let root;

beforeEach(() => {
  vi.clearAllMocks();
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  URL.createObjectURL = vi.fn(() => 'blob:private-photo');
  URL.revokeObjectURL = vi.fn();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  container.remove();
});

describe('authenticated private photo preview', () => {
  it('loads the private image through the authenticated API and revokes its object URL', async () => {
    api.get.mockResolvedValue({ data: new Blob(['image'], { type: 'image/jpeg' }) });
    await act(async () => root.render(
      <AuthenticatedPhotoPreview
        photo="/uploads/passports/passport_5_123.jpg"
        title="Passport photo"
        onClose={() => {}}
      />
    ));

    await waitFor(() => expect(container.querySelector('img')?.src).toBe('blob:private-photo'));
    expect(api.get).toHaveBeenCalledWith(
      '/users/passport-photo/passport_5_123.jpg',
      { responseType: 'blob' }
    );
    await act(async () => root.unmount());
    root = null;
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:private-photo');
  });

  it('shows an expired-session state and retries without opening a new tab', async () => {
    api.get.mockRejectedValueOnce({ response: { status: 401 } })
      .mockResolvedValueOnce({ data: new Blob(['image'], { type: 'image/jpeg' }) });
    await act(async () => root.render(
      <AuthenticatedPhotoPreview
        photo="/uploads/passports/passport_5_123.jpg"
        onClose={() => {}}
      />
    ));

    await waitFor(() => expect(container.textContent).toContain('Your session may have expired'));
    const retryButton = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Retry');
    await act(async () => fireEvent.click(retryButton));
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(container.querySelector('img')).toBeTruthy());
  });

  it('reports a missing saved file and keeps retry available', async () => {
    api.get.mockRejectedValue({ response: { status: 404 } });
    await act(async () => root.render(
      <AuthenticatedPhotoPreview
        photo="/uploads/passports/passport_5_123.jpg"
        onClose={() => {}}
      />
    ));

    await waitFor(() => expect(container.textContent).toContain('saved photo file is missing'));
    expect(Array.from(container.querySelectorAll('button')).some((button) => button.textContent === 'Retry')).toBe(true);
  });
});
