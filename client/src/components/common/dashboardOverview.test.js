import { describe, expect, it } from 'vitest';
import {
  categoryChart, fmtCount, monthlyChart, recentActivity, shortcutCards, statusChart, toCount,
} from './dashboardOverview';

describe('dashboardOverview helpers', () => {
  it('renders missing counts as 0, never invented', () => {
    expect(toCount(null)).toBe(0);
    expect(toCount('-')).toBe(0);
    expect(fmtCount(undefined)).toBe('0');
    expect(fmtCount('1,234')).toBe('1,234');
  });

  it('counts real records by status, keeping zero labels', () => {
    const chart = statusChart('Tickets by status', [{ s: 'open' }, { s: 'resolved' }, { s: 'open' }],
      (r) => r.s, [['Open', ['open']], ['Resolved', ['resolved']], ['Closed', ['closed']]]);
    expect(chart.data).toEqual([
      { label: 'Open', value: 2 }, { label: 'Resolved', value: 1 }, { label: 'Closed', value: 0 },
    ]);
  });

  it('buckets dated records into the last 12 months with zero months kept', () => {
    const now = new Date();
    const chart = monthlyChart('Bookings', [{ d: now.toISOString() }, { d: 'not-a-date' }], (r) => r.d);
    expect(chart.data).toHaveLength(12);
    expect(chart.data[11].value).toBe(1);
    expect(chart.data.reduce((s, d) => s + d.value, 0)).toBe(1);
  });

  it('keeps shortcut destinations and defaults their count to 0', () => {
    const go = () => {};
    expect(shortcutCards([{ label: 'Tickets', description: 'Inbox', onClick: go }]))
      .toEqual([{ label: 'Tickets', value: '0', detail: 'Inbox', onClick: go }]);
    expect(categoryChart('Pages', [{ label: 'States', value: null }]).data)
      .toEqual([{ label: 'States', value: 0 }]);
    expect(recentActivity([]).items).toEqual([]);
  });
});
