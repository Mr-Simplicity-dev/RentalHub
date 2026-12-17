import React from 'react';
import { Link } from 'react-router-dom';
import { FaHeadset } from 'react-icons/fa';

/**
 * SidebarHelpCard — the ONE sidebar help-card design for every dashboard.
 * Both shells render this exact component (AdminLayout for the admin
 * dashboards, DashboardShell for tenant/landlord/agent/marketing/lawyer),
 * so the card looks identical everywhere. Super Admin renders no help
 * card at all (AdminLayout gates it with !isSuperAdmin, per instruction).
 * It sits below the scrollable nav, so it never covers navigation items.
 */
export default function SidebarHelpCard({ to, subtitle = 'Our support team is here to help you.', status }) {
  if (!to) return null;
  return (
    <div className="shrink-0 px-3 pb-2">
      <div className="rounded-2xl bg-[#0a2a5e] p-4 text-white">
        <p className="flex items-center gap-2 text-sm font-bold"><FaHeadset aria-hidden="true" /> Need help?</p>
        <p className="mt-1 text-xs text-blue-100">{subtitle}</p>
        {status && (
          <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-400" />
            {status}
          </p>
        )}
        <Link to={to} className="mt-2 inline-flex min-h-10 items-center justify-center rounded-full bg-white px-5 py-1.5 text-sm font-semibold text-[#0a2a5e] transition-colors hover:bg-amber-100">
          Get support
        </Link>
      </div>
    </div>
  );
}
