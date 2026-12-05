import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, within } from '@testing-library/dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Header from './Header';
import { SocketContext } from '../../context/SocketContext';
import api from '../../services/api';

vi.mock('../../context/SocketContext', async () => {
  const React = await import('react');
  return { SocketContext: React.createContext(null) };
});
vi.mock('../../hooks/useAuth', () => ({useAuth: () => ({user:{id:2,user_type:'tenant',full_name:'Test recipient'},isAuthenticated:true,logout:()=>{}})}));
vi.mock('../../services/api', () => ({default:{get:vi.fn(),patch:vi.fn()}}));
vi.mock('../../services/authStorage', () => ({isImpersonatingSession:()=>false}));
vi.mock('../../utils/notificationSound', () => ({playNotificationSound:vi.fn()}));
vi.mock('../../hooks/useSpokenNotifications', () => ({useSpokenNotifications:()=>({})}));
vi.mock('../calls/HeadphoneSupportButton', () => ({default:()=>null}));
vi.mock('../admin/AssistedRegistrationCard', () => ({default:()=>null}));
vi.mock('./UserAvatar', () => ({default:()=>null}));
vi.mock('react-i18next', () => ({useTranslation:()=>({t:(key,fallback,params)=>typeof fallback==='string'?fallback.replace('{{count}}',String(params?.count??'')):key})}));
let host,root,counts,events,socket;
beforeEach(()=>{
  globalThis.IS_REACT_ACT_ENVIRONMENT=true;
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
  events=new Map();socket={on:(event,fn)=>events.set(event,fn),off:(event)=>events.delete(event)};
  counts={total:0,unread_messages:0,unread_notifications:0};
  api.get.mockImplementation(async url=>({data:{success:true,data:url==='/notifications/unread/activity'?{...counts}:url==='/notifications/preferences'?{}:[]}}));
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();});
test('internal message updates the web envelope, bell and inbox link, then clears when read', async()=>{
  await act(async()=>root.render(<MemoryRouter><SocketContext.Provider value={{socket}}><Header/></SocketContext.Provider></MemoryRouter>));
  const envelope=host.querySelector('[data-tour-id="header-messages"]');
  const bell=host.querySelector('[data-tour-id="header-notifications"] button');
  expect(envelope.textContent.trim()).toBe('');
  expect(bell.textContent.trim()).toBe('');
  counts={total:1,unread_messages:1,unread_notifications:0};
  await act(async()=>{events.get('unread:changed')();await new Promise(resolve=>setTimeout(resolve,200));});
  expect(envelope.textContent.trim()).toBe('1');
  expect(bell.textContent.trim()).toBe('1');
  await act(async()=>fireEvent.click(bell));
  expect(within(host).getByText('1 unread messages')).toBeTruthy();
  counts={total:0,unread_messages:0,unread_notifications:0};
  await act(async()=>{events.get('unread:changed')();await new Promise(resolve=>setTimeout(resolve,200));});
  expect(envelope.textContent.trim()).toBe('');
  expect(bell.textContent.trim()).toBe('');
});
