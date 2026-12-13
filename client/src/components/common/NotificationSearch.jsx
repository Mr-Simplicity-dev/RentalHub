import { useEffect, useMemo, useState } from 'react';
import { FaSearch } from 'react-icons/fa';
import { useTranslation } from 'react-i18next';

const normalize = value => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

export function useNotificationSearch(notifications, isOpen) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!isOpen) setQuery('');
  }, [isOpen]);

  const visibleNotifications = useMemo(() => {
    const words = normalize(query).trim().split(/\s+/).filter(Boolean);
    if (!words.length) return notifications;

    return notifications.filter(({ title, message, body }) => {
      const text = normalize([title, message, body].filter(Boolean).join(' '));
      return words.every(word => text.includes(word));
    });
  }, [notifications, query]);

  return { query, setQuery, visibleNotifications, isSearching: Boolean(query.trim()) };
}

export function NotificationSearchField({ value, onChange }) {
  const { t } = useTranslation();
  const label = t('header.search_notifications', 'Search notifications');

  return (
    <label className="relative block shrink-0 border-b border-slate-100 px-4 py-2">
      <FaSearch aria-hidden="true" className="pointer-events-none absolute left-7 top-1/2 -translate-y-1/2 text-xs text-slate-500 rtl:left-auto rtl:right-7" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={event => onChange(event.target.value)}
        className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500 rtl:pl-3 rtl:pr-9"
      />
    </label>
  );
}
