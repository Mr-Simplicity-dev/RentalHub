import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaWhatsapp } from 'react-icons/fa';

export function buildRoleShareUrl(role) {
  const origin =
    typeof window !== 'undefined' &&
    window.location?.origin &&
    window.location.origin !== 'null'
      ? window.location.origin
      : 'https://rentalhub.com.ng';
  const type = role?.opportunity_type === 'volunteer' ? 'volunteer' : 'employment';
  return `${origin}/careers?type=${type}&role=${encodeURIComponent(role.id)}`;
}

export function buildRoleWhatsAppUrl(role) {
  const volunteer = role?.opportunity_type === 'volunteer';
  const shareUrl = buildRoleShareUrl(role);
  const fullDescription = String(role.description || '')
    .replace(/\r\n/g, '\n')
    .trim();

  const lines = [
    volunteer
      ? `*Volunteer Opportunity at Amana RentalHub NG: ${role.title}*`
      : `*Job Opportunity at Amana RentalHub NG: ${role.title}*`,
    role.service_state ? `Location: ${role.service_state}` : '',
    volunteer ? 'Free to apply — no application fee or degree required.' : '',
    fullDescription ? `\n*Job Description:*\n${fullDescription}` : '',
    `\nApply here: ${shareUrl}`,
  ].filter(Boolean);

  return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
}

export const buildVolunteerShareUrl = buildRoleShareUrl;
export const buildVolunteerWhatsAppUrl = buildRoleWhatsAppUrl;

export default function OpportunityPicker({ roles, filter, onFilter, selected, onSelect }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(null);
  const visible = roles.filter(
    (role) => filter === 'all' || (role.opportunity_type || 'employment') === filter
  );

  return (
    <section className="min-w-0 space-y-4 lg:col-span-2" aria-label={t('careers.opportunities_title')}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h3 className="text-xl font-semibold text-slate-900">{t('careers.opportunities_title')}</h3>
        <div className="flex flex-wrap gap-2" aria-label={t('careers.opportunity_type')}>
          {['all', 'employment', 'volunteer'].map((type) => (
            <button
              key={type}
              type="button"
              aria-pressed={filter === type}
              onClick={() => onFilter(type)}
              className={
                'min-h-11 rounded-full border px-4 py-2 text-sm font-medium motion-safe:transition ' +
                (filter === type
                  ? 'border-primary-700 bg-primary-700 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-primary-400')
              }
            >
              {t('careers.opportunity_' + type)}
            </button>
          ))}
        </div>
      </div>

      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        {visible.map((role) => {
          const volunteer = role.opportunity_type === 'volunteer';
          const active = String(selected) === String(role.id);
          const description = role.description || '';
          const canExpand = description.length > 260;
          const isExpanded = expanded === role.id;

          return (
            <article
              key={role.id}
              className={
                'flex min-w-0 flex-col justify-between rounded-2xl border p-4 sm:p-5 ' +
                (active
                  ? 'border-primary-500 bg-primary-50 ring-1 ring-primary-500'
                  : 'border-slate-200 bg-white')
              }
            >
              <div>
                <span
                  className={
                    'inline-flex rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ' +
                    (volunteer ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800')
                  }
                >
                  {t('careers.opportunity_' + (volunteer ? 'volunteer' : 'employment'))}
                </span>
                <h4 className="mt-3 break-words text-lg font-semibold text-slate-900">
                  {role.title}
                </h4>
                <p className="mt-1 text-sm font-medium text-slate-600">
                  {t(volunteer ? 'careers.volunteer_position' : 'careers.employment_position')}
                </p>
                {description && (
                  <p
                    className={
                      'mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600 ' +
                      (canExpand && !isExpanded ? 'line-clamp-5' : '')
                    }
                  >
                    {description}
                  </p>
                )}
                {canExpand && (
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => setExpanded(isExpanded ? null : role.id)}
                    className="mt-2 text-sm font-semibold text-primary-700 underline-offset-4 hover:underline"
                  >
                    {t(isExpanded ? 'careers.role_details_hide' : 'careers.role_details_show')}
                  </button>
                )}
                {volunteer && (
                  <p className="mt-3 text-sm font-semibold text-emerald-800">
                    {t('careers.volunteer_free')}
                  </p>
                )}
                {volunteer && (
                  <p className="mt-1 text-xs leading-5 text-emerald-700">
                    {t('careers.volunteer_open_to_all')}
                  </p>
                )}
              </div>

              <div className="mt-4 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => onSelect(role)}
                  className="btn btn-primary w-full whitespace-normal"
                >
                  {t(volunteer ? 'careers.apply_volunteer' : 'careers.apply_employment')}
                </button>
                <a
                  href={buildRoleWhatsAppUrl(role)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t('careers.share_role_whatsapp_aria', {
                    title: role.title,
                    defaultValue: `Share ${role.title} on WhatsApp`,
                  })}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-600 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-600 hover:text-white"
                >
                  <FaWhatsapp className="shrink-0 text-base" aria-hidden="true" />
                  <span>{t('careers.share_on_whatsapp', 'Share on WhatsApp')}</span>
                </a>
              </div>
            </article>
          );
        })}
      </div>

      {!visible.length && (
        <p
          role="status"
          className="rounded-xl border border-dashed border-slate-300 p-5 text-sm text-slate-600"
        >
          {t('careers.no_opportunities')}
        </p>
      )}
    </section>
  );
}
