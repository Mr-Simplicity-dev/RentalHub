import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { fireEvent, within } from '@testing-library/dom';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import '../i18n';
import api from '../services/api';
import { propertyService } from '../services/propertyService';
import Home from './Home';

vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
vi.mock('../services/api', () => ({ default: { get: vi.fn() } }));
vi.mock('../services/propertyService', () => ({
  propertyService: { getFeaturedProperties: vi.fn(), getPopularLocations: vi.fn() },
}));
vi.mock('../components/common/AdSpace', () => ({ default: () => null }));
vi.mock('../components/common/ShareMenu', () => ({ default: () => null }));
vi.mock('../components/common/WhatsAppBotWidget', () => ({ default: () => null }));
vi.mock('../components/common/FloatingContactWidget', () => ({ default: () => null }));
vi.mock('../components/promo/CommercialVideoShowcase', () => ({ default: () => <p>Commercial preview</p> }));
vi.mock('../components/promo/ProductDemoCommercial', () => ({ default: () => <p>Interactive tour</p> }));

const CurrentLocation = () => {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
};

let container;
let root;
let screen;

const mount = () => act(async () => {
  root.render(<MemoryRouter><Home /><CurrentLocation /></MemoryRouter>);
});

beforeEach(() => {
  vi.clearAllMocks();
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  api.get.mockResolvedValue({ data: {} });
  propertyService.getFeaturedProperties.mockResolvedValue({ success: true, data: [] });
  propertyService.getPopularLocations.mockResolvedValue({ success: true, data: [] });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  screen = within(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

test('search is immediately usable and navigates with the full search phrase', async () => {
  await mount();
  const search = screen.getByRole('searchbox');
  await act(async () => fireEvent.change(search, { target: { value: '  Abuja & 2 beds  ' } }));
  await act(async () => fireEvent.submit(screen.getByRole('search')));
  const url = new URL(screen.getByRole('status').textContent, 'https://rentalhub.test');
  expect(url.pathname).toBe('/properties');
  expect(url.searchParams.get('search')).toBe('Abuja & 2 beds');
});

test('featured homes come before the tour and preserve the request and resolved cases links', async () => {
  propertyService.getFeaturedProperties.mockResolvedValue({
    success: true, data: [{ id: 81, title: 'Test home', primary_photo: '/test-home.webp' }],
  });
  await mount();
  const featured = screen.getByRole('heading', { name: 'Featured homes' });
  const tour = screen.getByRole('heading', { name: 'See how Amana RentalHub works' });
  expect(featured.compareDocumentPosition(tour) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const hero = within(screen.getByRole('region', { name: 'Find your next home in Nigeria.' }));
  expect(hero.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
    '/properties?request=1#tenant-request',
    '/cases',
  ]);
  expect(screen.getByRole('img', { name: 'Test home' }).closest('[data-home-reveal]')).toBeTruthy();
});

test('the interactive tour and commercial mount on request and unmount when closed', async () => {
  await mount();
  expect(screen.queryByText('Interactive tour')).toBeNull();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Watch the tour' })));
  expect(await screen.findByText('Interactive tour')).toBeTruthy();
  expect(screen.getByText('Commercial preview')).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Close the tour' })));
  expect(screen.queryByText('Interactive tour')).toBeNull();
});
