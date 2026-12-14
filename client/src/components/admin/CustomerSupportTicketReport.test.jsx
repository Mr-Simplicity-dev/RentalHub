import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { getByRole, fireEvent } from '@testing-library/dom';
import { expect, it, vi } from 'vitest';
import CustomerSupportTicketReport from './CustomerSupportTicketReport';
import api from '../../services/api';

vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));

it('shows the complete scoped report and can refresh after a failed load', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  api.get.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ data: {
    level: 'zone',
    dashboard: { total_tickets: 112, open_tickets: 7, in_progress_tickets: 5, closed_tickets: 100,
      escalated_tickets: 15, unassigned_tickets: 1, pool_admins: 4, avg_response_hours: '3.5' }
  } });
  try {
    await act(async () => root.render(<CustomerSupportTicketReport />));
    expect(getByRole(host, 'alert').textContent).toMatch(/Could not load/);
    await act(async () => fireEvent.click(getByRole(host, 'button', { name: 'Refresh report' })));
    const report = getByRole(host, 'region', { name: 'Ticket report' });
    for (const value of ['112', '7', '5', '100', '15', '1', '4', '3.5']) {
      expect([...report.querySelectorAll('dd')].some(item => item.textContent === value)).toBe(true);
    }
    expect(api.get).toHaveBeenLastCalledWith('/support/admin/dashboard', expect.objectContaining({ signal: expect.anything() }));
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
