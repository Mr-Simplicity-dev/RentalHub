import React from 'react';
import { FaArrowLeft, FaChevronRight } from 'react-icons/fa';
import { Link } from 'react-router-dom';

/**
 * Professional breadcrumb placed at the top-left of the content area,
 * directly under the sticky header — never floating over page content.
 */
const BackToSuperAdminOverview = ({ to = '/super-admin?tab=overview', currentLabel }) => (
  <nav aria-label="Breadcrumb" className="flex min-h-9 items-center gap-2 text-sm">
    <Link
      to={to}
      className="inline-flex items-center gap-1.5 rounded-md px-1 py-1 font-semibold text-[#0a2a5e] transition hover:bg-blue-50 hover:text-[#123a7a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-200"
    >
      <FaArrowLeft aria-hidden="true" className="text-xs" />
      Overview
    </Link>
    {currentLabel && (
      <>
        <FaChevronRight aria-hidden="true" className="text-[10px] text-slate-400" />
        <span aria-current="page" className="truncate font-medium text-slate-500">{currentLabel}</span>
      </>
    )}
  </nav>
);

export default BackToSuperAdminOverview;
