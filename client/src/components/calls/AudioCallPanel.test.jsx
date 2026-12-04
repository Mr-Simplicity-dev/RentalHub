import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { fireEvent, within } from '@testing-library/dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import AudioCallPanel from './AudioCallPanel';
import CallNotification from './CallNotification';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_key, fallback) => fallback }) }));
let host, root;
const stream = { getVideoTracks: () => [{ readyState: 'live', muted: false }] };
const props = {
  call: { callId: '1', callType: 'audio', caller: { id: 1 }, receiver: { id: 2 } },
  currentUserId: 2, status: 'connected', cameraEnabled: false,
  microphoneEnabled: true, screenShareSupported: true,
  onToggleCamera: vi.fn(), onToggleScreenShare: vi.fn(),
  onEnd: vi.fn(),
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
  const ui = within(document.body);
  expect(ui.getByText('Video call requested')).toBeTruthy();
  expect(document.body.querySelector('video').className).toContain('invisible');
  await act(async () => fireEvent.click(ui.getByRole('button', { name: 'Accept video' })));
  expect(document.body.querySelector('video').className).not.toContain('invisible');
  expect(props.onToggleCamera).not.toHaveBeenCalled();
});

test('a shared screen is visible in an audio call and a stopped camera hides the last frame', async () => {
  await render({ remoteMediaMode: 'screen', remoteStream: stream });
  expect(document.body.querySelector('video').className).toContain('object-contain');
  expect(document.body.querySelector('video').className).not.toContain('invisible');
  expect(within(document.body).queryByRole('button', { name: 'Accept video' })).toBeNull();
  await render({ remoteMediaMode: 'off', remoteStream: stream });
  expect(within(document.body).getByText('Video paused')).toBeTruthy();
  expect(within(document.body).getByAltText('Amana RentalHub')).toBeTruthy();
  expect(document.body.querySelector('video').className).toContain('invisible');
});

test('audio and video callers see hold, hide incoming frames and resume on the same call', async () => {
  await render({ remoteMediaMode: 'hold' });
  expect(within(document.body).getByText('Call on hold')).toBeTruthy();
  expect(document.body.querySelector('audio').muted).toBe(true);
  await render({ remoteMediaMode: 'camera', remoteStream: stream, call: { ...props.call, callType: 'video' } });
  expect(document.body.querySelector('video').className).not.toContain('invisible');
  expect(document.body.querySelector('audio').muted).toBe(false);
  await render({ remoteMediaMode: 'hold', remoteStream: stream, call: { ...props.call, callType: 'video' } });
  expect(within(document.body).getAllByText('Call on hold').length).toBeGreaterThan(0);
  expect(document.body.querySelector('video').className).toContain('invisible');
});

test('video and screen sharing maximize and restore without remounting or ending the call', async () => {
  host.style.transform = 'translateY(-1000px)';
  host.style.overflow = 'hidden';
  await render({ remoteMediaMode: 'screen', remoteStream: stream });
  const panel = within(document.body).getByRole('region', { name: 'Call window' });
  expect(panel.parentElement).toBe(document.body);
  expect(host.contains(panel)).toBe(false);
  const inside = within(panel);
  const video = panel.querySelector('video');
  const audio = panel.querySelector('audio');
  const endCall = inside.getByRole('button', { name: 'End call' });
  expect(endCall.closest('header')).toBeTruthy();
  await act(async () => fireEvent.click(inside.getByRole('button', { name: 'Maximize call window' })));
  expect(panel.className).toContain('rh-call-window--maximized');
  expect(panel.querySelector('video')).toBe(video);
  expect(panel.querySelector('audio')).toBe(audio);
  expect(video.srcObject).toBe(stream);
  expect(inside.getByRole('button', { name: 'Restore call window' }).getAttribute('aria-pressed')).toBe('true');
  await act(async () => fireEvent.keyDown(inside.getByRole('button', { name: 'Restore call window' }), { key: 'Escape' }));
  expect(panel.className).not.toContain('rh-call-window--maximized');
  expect(panel.querySelector('video')).toBe(video);
  expect(props.onEnd).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(inside.getByRole('button', { name: 'Maximize call window' })));
  await render({ call: { ...props.call, callId: '2', callType: 'video' }, remoteMediaMode: 'camera', remoteStream: stream });
  expect(panel.className).not.toContain('rh-call-window--maximized');
});

test('incoming call notice uses a viewport-bounded portal and keeps accept/reject actions', async () => {
  const accept = vi.fn(), reject = vi.fn();
  await act(async () => root.render(<CallNotification incomingCall={{ ...props.call, caller: { full_name: 'Tenant' } }} onAccept={accept} onReject={reject} />));
  const panel = within(document.body).getByRole('region', { name: 'Call notification' });
  expect(panel.parentElement).toBe(document.body);
  expect(panel.className).toContain('rh-call-window--notification');
  await act(async () => fireEvent.click(within(panel).getByRole('button', { name: 'Accept' })));
  expect(accept).toHaveBeenCalledWith('1');
  await act(async () => fireEvent.click(within(panel).getByRole('button', { name: 'Reject' })));
  expect(reject).toHaveBeenCalledWith('1');
});

test('outgoing calls say connecting until the receiving device confirms its alert', async () => {
  const outgoing = { ...props.call, receiverOnline: false };
  await act(async () => root.render(<CallNotification outgoingCall={outgoing} />));
  expect(within(document.body).getByText('Connecting to the receiver…')).toBeTruthy();
  expect(within(document.body).queryByText('Ringing…')).toBeNull();
  await act(async () => root.render(<CallNotification outgoingCall={{ ...outgoing, receiverAlerted: true }} />));
  expect(within(document.body).getByText('Ringing…')).toBeTruthy();
});
