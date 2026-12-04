import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { fireEvent, within } from '@testing-library/dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import LivePropertyPhotoCapture from './LivePropertyPhotoCapture';
import LivePropertyClipCapture from './LivePropertyClipCapture';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_key, fallback) => fallback }) }));
vi.mock('../../services/propertyService', () => ({ propertyService: {} }));
vi.mock('react-toastify', () => ({ toast: {error:vi.fn(),info:vi.fn()} }));

let host, root, media, previousMedia;
const makeStream = () => {
  const stop = vi.fn();
  return { stop, getTracks: () => [{stop}] };
};
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  media = vi.fn();
  previousMedia = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:media}});
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  if (previousMedia) Object.defineProperty(navigator,'mediaDevices',previousMedia);
  else delete navigator.mediaDevices;
  vi.restoreAllMocks();
});
const mount = async () => {
  let release;
  const claimCamera = next => { if (release !== next) release?.(); release = next; };
  await act(async () => root.render(<><LivePropertyPhotoCapture claimCamera={claimCamera}/><LivePropertyClipCapture claimCamera={claimCamera}/></>));
  return within(host);
};
test('opening the clip camera releases the photo camera and waits for a preview', async () => {
  const photo = makeStream(), clip = makeStream();
  media.mockResolvedValueOnce(photo).mockResolvedValueOnce(clip);
  const ui = await mount();
  await act(async () => fireEvent.click(ui.getByRole('button',{name:'Open camera'})));
  expect(host.querySelectorAll('video')).toHaveLength(1);
  await act(async () => fireEvent.click(ui.getByRole('button',{name:'Open clip camera'})));
  expect(photo.stop).toHaveBeenCalledTimes(1);
  expect(host.querySelectorAll('video')).toHaveLength(1);
  expect(ui.getByRole('button',{name:'Record clip'}).disabled).toBe(true);
  await act(async () => fireEvent.canPlay(host.querySelector('video')));
  expect(ui.getByRole('button',{name:'Record clip'}).disabled).toBe(false);
});
test('a delayed photo camera request cannot reopen after switching to clips', async () => {
  const photo = makeStream(), clip = makeStream();
  let resolvePhoto;
  media.mockImplementationOnce(()=>new Promise(resolve=>{resolvePhoto=resolve;})).mockResolvedValueOnce(clip);
  const ui = await mount();
  await act(async () => fireEvent.click(ui.getByRole('button',{name:'Open camera'})));
  await act(async () => fireEvent.click(ui.getByRole('button',{name:'Open clip camera'})));
  await act(async () => resolvePhoto(photo));
  expect(photo.stop).toHaveBeenCalledTimes(1);
  expect(host.querySelectorAll('video')).toHaveLength(1);
  expect(host.querySelector('video').srcObject).toBe(clip);
});
