import { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../services/api';
import { byDateDesc, countWhere, fmtCount, recentActivity, statusChart } from '../common/dashboardOverview';

export const formatFumigationCurrency = (value) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 })
    .format(Number(value) || 0);

// Role-scoped fumigation overview data (same endpoints the workspace uses;
// the backend scopes bookings/providers/stats to the signed-in admin).
export default function useFumigationOverview() {
  const [stats, setStats] = useState({});
  const [bookings, setBookings] = useState([]);
  const [providers, setProviders] = useState([]);

  const load = useCallback(async () => {
    const [statsRes, bookingsRes, providersRes] = await Promise.allSettled([
      api.get('/fumigation-cleaning/admin/stats'),
      api.get('/fumigation-cleaning/admin/bookings'),
      api.get('/fumigation-cleaning/admin/providers'),
    ]);
    if (statsRes.status === 'fulfilled') setStats(statsRes.value.data?.data || {});
    if (bookingsRes.status === 'fulfilled') {
      setBookings(Array.isArray(bookingsRes.value.data?.data) ? bookingsRes.value.data.data : []);
    }
    if (providersRes.status === 'fulfilled') {
      setProviders(Array.isArray(providersRes.value.data?.data) ? providersRes.value.data.data : []);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const operations = useMemo(() => ({
    pending: countWhere(bookings, (b) => b.booking_status === 'pending'),
    active: countWhere(bookings, (b) => ['confirmed', 'scheduled', 'in_progress'].includes(b.booking_status)),
    completed: countWhere(bookings, (b) => b.booking_status === 'completed'),
    cancelled: countWhere(bookings, (b) => b.booking_status === 'cancelled'),
  }), [bookings]);

  const cards = (scrollTo) => [
    { label: 'Total Bookings', value: fmtCount(stats.total_bookings ?? bookings.length), detail: 'fumigation and cleaning', scrollTo },
    { label: 'Revenue', value: formatFumigationCurrency(stats.total_revenue), detail: 'completed bookings', scrollTo },
    { label: 'Active Providers', value: fmtCount(stats.active_providers ?? providers.length), detail: 'service providers', scrollTo },
    { label: 'Completion Rate', value: `${Number(stats.completion_rate) || 0}%`, detail: 'of bookings completed', scrollTo },
    { label: 'Awaiting Action', value: fmtCount(operations.pending), detail: 'pending bookings', scrollTo },
    { label: 'Active Operations', value: fmtCount(operations.active), detail: 'confirmed or in progress', scrollTo },
    { label: 'Completed', value: fmtCount(operations.completed), detail: 'finished jobs', scrollTo },
    { label: 'Cancelled', value: fmtCount(operations.cancelled), detail: 'cancelled bookings', scrollTo },
  ];

  const chart = statusChart('Bookings by status', bookings, (b) => b.booking_status,
    [['Pending', ['pending']], ['Confirmed', ['confirmed']], ['Scheduled', ['scheduled']],
     ['In Progress', ['in_progress']], ['Completed', ['completed']], ['Cancelled', ['cancelled']]],
    'Real bookings in your scope');

  const activity = (viewAll) => recentActivity(
    byDateDesc(bookings, (b) => b.created_at || b.booking_date).map((b) => ({
      type: 'application',
      title: b.service_name || b.booking_reference || `Booking #${b.id}`,
      detail: [b.property_address, String(b.booking_status || '').replace(/_/g, ' ')].filter(Boolean).join(' · '),
      date: b.created_at || b.booking_date,
    })),
    viewAll,
  );

  return { stats, bookings, providers, operations, cards, chart, activity, load };
}
