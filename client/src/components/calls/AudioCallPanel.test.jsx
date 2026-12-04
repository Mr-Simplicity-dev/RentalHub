import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { fireEvent, within } from '@testing-library/dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import AudioCallPanel from './AudioCallPanel';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_key, fallback) => fallback }) }));
let host, root;
const stream = { getVideoTracks: () => [{ readyState: 'live', muted: false }] };
const props = {
  call: { callId: '1', callType: 'audio', caller: { id: 1 }, receiver: { id: 2 } },
  currentUserId: 2, status: 'connected', cameraEnabled: false,
  microphoneEnabled: true, screenShareSupported: true,
  onToggleCamera: vi.fn(), onToggleScreenShare: vi.fn(),
};
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const render = extra => act(async () => root.render(<AudioCallPanel {...props} {...extra} />));

test('an audio call reports a remote camera upgrade and accepts video without opening the local camera', async () => {
  await render({ remoteMediaMode: 'camera', remoteStream: stream });
  const ui = within(host);
  expect(ui.getByText('Video call requested')).toBeTruthy();
  expect(host.querySelector('video').className).toContain('invisible');
  await act(async () => fireEvent.click(ui.getByRole('button', { name: 'Accept video' })));
  expect(host.querySelector('video').className).not.toContain('invisible');
  expect(props.onToggleCamera).not.toHaveBeenCalled();
});

test('a shared screen is visible in an audio call and a stopped camera hides the last frame', async () => {
  await render({ remoteMediaMode: 'screen', remoteStream: stream });
  expect(host.querySelector('video').className).toContain('object-contain');
  expect(host.querySelector('video').className).not.toContain('invisible');
  expect(within(host).queryByRole('button', { name: 'Accept video' })).toBeNull();
  await render({ remoteMediaMode: 'off', remoteStream: stream });
  expect(within(host).getByText('Video paused')).toBeTruthy();
  expect(within(host).getByAltText('Amana RentalHub')).toBeTruthy();
  expect(host.querySelector('video').className).toContain('invisible');
});

test('audio and video callers see hold, hide incoming frames and resume on the same call', async () => {
  await render({ remoteMediaMode: 'hold' });
  expect(within(host).getByText('Call on hold')).toBeTruthy();
  expect(host.querySelector('audio').muted).toBe(true);
  await render({ remoteMediaMode: 'camera', remoteStream: stream, call: { ...props.call, callType: 'video' } });
  expect(host.querySelector('video').className).not.toContain('invisible');
  expect(host.querySelector('audio').muted).toBe(false);
  await render({ remoteMediaMode: 'hold', remoteStream: stream, call: { ...props.call, callType: 'video' } });
  expect(within(host).getAllByText('Call on hold').length).toBeGreaterThan(0);
  expect(host.querySelector('video').className).toContain('invisible');
});
