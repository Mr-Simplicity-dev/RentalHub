import DashboardKit from '../components/common/DashboardKit';
import { byDateDesc, categoryChart, fmtCount, recentActivity, shortcutCards } from '../components/common/dashboardOverview';
import SeoIntelligencePanel from '../components/admin/SeoIntelligencePanel';
import { useEffect, useState, useCallback } from 'react';
import { toast } from 'react-toastify';
import {
  FaGlobe, FaFileCode, FaMapMarkedAlt, FaHome, FaLink,
  FaSyncAlt, FaSearch, FaExternalLinkAlt, FaChartBar,
} from 'react-icons/fa';
import api from '../services/api';
import { useTranslation } from 'react-i18next';

const SeoDashboard = () => {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sitemapXml, setSitemapXml] = useState(null);
  const [showSitemap, setShowSitemap] = useState(false);
  const [stateSearch, setStateSearch] = useState('');
  const [rankings, setRankings] = useState({ latestByKeyword: [], history: [] });
  const [checkingRankings, setCheckingRankings] = useState(false);

  const loadData = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true); else setRefreshing(true);
    try {
      const res = await api.get('/admin/seo');
      setData(res.data?.data || res.data || null);
    } catch (err) {
      toast.error(err.response?.data?.message || t('seo_dashboard.load_failed'));
    } finally {
      if (isInitial) setLoading(false); else setRefreshing(false);
    }
  }, [t]);

  const loadRankings = useCallback(async () => {
    try {
      const res = await api.get('/admin/seo/rankings');
      setRankings(res.data?.data || { latestByKeyword: [], history: [] });
    } catch (err) {
      toast.error(err.response?.data?.message || t('seo_dashboard.rankings_failed'));
    }
  }, [t]);

  useEffect(() => {
    loadData(true);
    loadRankings();
  }, [loadData, loadRankings]);

  const handleRegenerate = async () => {
    if (!window.confirm(t('seo_dashboard.regenerate_confirm'))) return;
    try {
      setRefreshing(true);
      const res = await api.post('/admin/seo/regenerate-sitemap');
      toast.success(t('seo_dashboard.regenerated', { count: res.data?.data?.urlCount || 0 }));
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || t('seo_dashboard.regen_failed'));
    } finally {
      setRefreshing(false);
    }
  };

  const handleViewSitemap = async () => {
    try {
      setRefreshing(true);
      const res = await api.get('/admin/seo/sitemap-xml');
      setSitemapXml(res.data?.data?.xml);
      setShowSitemap(true);
    } catch (err) {
      toast.error(err.response?.data?.message || t('seo_dashboard.sitemap_fetch_failed'));
    } finally {
      setRefreshing(false);
    }
  };

  const handlePingGoogle = async () => {
    try {
      const res = await api.post('/admin/seo/search-console/submit-sitemap');
      toast.success(res.data?.data?.google_accepted ? 'Google accepted the sitemap. Indexing is not guaranteed.' : 'Sitemap submission has not been confirmed.');
    } catch (err) {
      toast.error(err.response?.data?.message || t('seo_dashboard.google_ping_failed'));
    }
  };

  const handleRankingCheck = async () => {
    if (!window.confirm(t('seo_dashboard.ranking_confirm'))) return;

    try {
      setCheckingRankings(true);
      const res = await api.post('/admin/seo/rankings/check');
      toast.success(res.data?.message || t('seo_dashboard.ranking_checked'));
      await loadRankings();
    } catch (err) {
      toast.error(err.response?.data?.message || t('seo_dashboard.ranking_check_failed'));
    } finally {
      setCheckingRankings(false);
    }
  };

  if (loading) {
    return <div className="flex items-center justify-center py-16"><div className="h-8 w-8 animate-spin rounded-full border-4 border-primary-600 border-t-transparent" /></div>;
  }

  const summary = data?.summary || {};
  const stateBreakdown = data?.stateBreakdown || [];
  const filteredStates = stateSearch
    ? stateBreakdown.filter(s => s.state_name?.toLowerCase().includes(stateSearch.toLowerCase()))
    : stateBreakdown;

  const statCards = [
    { label: t('seo_dashboard.stat_state_pages'), value: summary.statePages, icon: FaGlobe, color: 'bg-blue-50 text-blue-600' },
    { label: t('seo_dashboard.stat_lga_pages'), value: summary.lgaPages, icon: FaMapMarkedAlt, color: 'bg-green-50 text-green-600' },
    { label: t('seo_dashboard.stat_area_pages'), value: summary.areaPages, icon: FaHome, color: 'bg-emerald-50 text-emerald-600' },
    { label: t('seo_dashboard.stat_property_pages'), value: summary.propertyPages, icon: FaFileCode, color: 'bg-orange-50 text-orange-600' },
    { label: t('seo_dashboard.stat_sitemap_urls'), value: summary.sitemapUrls, icon: FaLink, color: 'bg-teal-50 text-teal-600' },
  ];


  const barData = [
    { label: t('seo_dashboard.chart_states'), value: summary.statePages || 0, color: 'bg-blue-500' },
    { label: t('seo_dashboard.chart_lgas'), value: summary.lgaPages || 0, color: 'bg-green-500' },
    { label: t('seo_dashboard.chart_areas'), value: summary.areaPages || 0, color: 'bg-blue-500' },
    { label: t('seo_dashboard.chart_properties'), value: summary.propertyPages || 0, color: 'bg-orange-500' },
  ];

  return (
    <div className="space-y-6">
<DashboardKit
          title={"SEO Dashboard"}
          subtitle="Indexable pages, sitemap health and keyword rankings."
          heroStats={[
            { label: 'Total SEO Pages', value: fmtCount(summary.totalSeoPages), detail: 'indexable pages' },
            { label: 'Sitemap URLs', value: fmtCount(summary.sitemapUrls), detail: 'in the sitemap' },
            { label: 'Keywords Tracked', value: fmtCount(rankings.latestByKeyword?.length), detail: 'latest ranking checks' },
          ]}
          statCards={[
            ...statCards.map((card) => ({ label: card.label, value: fmtCount(card.value), detail: 'SEO pages', icon: card.icon, details: { title: card.label, empty: 'No state breakdown yet.', rows: stateBreakdown.map((s) => ({ id: s.state_name, title: s.state_name, subtitle: `${fmtCount(s.property_count ?? s.properties ?? 0)} properties`, meta: `${fmtCount(s.page_count ?? s.pages ?? 0)} pages` })) } })),
            { label: 'Total SEO Pages', value: fmtCount(summary.totalSeoPages), detail: 'indexable pages', details: { title: 'Total SEO Pages', empty: 'No SEO pages yet.', rows: barData.map((b) => ({ id: b.label, title: b.label, meta: fmtCount(b.value) })) } },
            { label: 'States With Pages', value: fmtCount(summary.statesWithPages), detail: 'states with properties', details: { title: 'States With Pages', empty: 'No states with pages yet.', rows: stateBreakdown.filter((s) => Number(s.property_count ?? s.properties ?? 0) > 0).map((s) => ({ id: s.state_name, title: s.state_name, meta: `${fmtCount(s.property_count ?? s.properties ?? 0)} properties` })) } },
            { label: 'States Without Properties', value: fmtCount(summary.statesWithNoProperties), detail: 'no listings yet', details: { title: 'States Without Properties', empty: 'Every state has properties.', rows: stateBreakdown.filter((s) => Number(s.property_count ?? s.properties ?? 0) === 0).map((s) => ({ id: s.state_name, title: s.state_name })) } },
            { label: 'Keywords Tracked', value: fmtCount(rankings.latestByKeyword?.length), detail: 'latest ranking checks', details: { title: 'Keywords Tracked', empty: 'No keywords tracked yet.', rows: (rankings.latestByKeyword || []).map((r) => ({ id: r.keyword, title: r.keyword, subtitle: r.found ? `Position #${r.position}` : 'Not found in returned results', meta: r.checkedAt ? new Date(r.checkedAt).toLocaleDateString('en-GB') : '' })) } },
            ...shortcutCards([
              { label: 'Regenerate Sitemap', description: 'Rebuild the sitemap', badge: summary.sitemapUrls, onClick: handleRegenerate },
              { label: 'Ping Google', description: 'Submit sitemap to Search Console', onClick: handlePingGoogle },
            ]),
          ]}
          chart={categoryChart(t('seo_dashboard.page_type_distribution'), barData, 'Indexable pages by type')}
          activity={recentActivity(
            byDateDesc(rankings.history, (r) => r.checkedAt).map((r) => ({
              type: 'verification',
              title: r.keyword || 'Keyword check',
              detail: r.found ? `Position #${r.position}` : 'Not found in returned results',
              date: r.checkedAt,
            })),
            { label: 'View all', details: { title: 'Ranking history', empty: 'No ranking checks yet.', rows: byDateDesc(rankings.history, (r) => r.checkedAt).map((r) => ({ id: `${r.keyword}-${r.checkedAt}`, title: r.keyword || 'Keyword check', subtitle: r.found ? `Position #${r.position}` : 'Not found in returned results', meta: r.checkedAt ? new Date(r.checkedAt).toLocaleDateString('en-GB') : '' })) } },
          )}
          scope="National"
          actions={[{ label: 'Regenerate', detail: summary.sitemapUrls ? `${summary.sitemapUrls} sitemap URLs` : 'Rebuild sitemap', onClick: handleRegenerate }, { label: 'Sitemap', detail: summary.totalSeoPages ? `${summary.totalSeoPages} SEO pages` : 'View sitemap', onClick: handleViewSitemap }, { label: 'Ping Google', detail: 'Submit sitemap', onClick: handlePingGoogle }, { label: 'Rankings', detail: rankings.latestByKeyword?.length ? `${rankings.latestByKeyword.length} keywords tracked` : 'Keyword positions', badge: rankings.latestByKeyword?.length || undefined, onClick: handleRankingCheck }]}
          alert={{ title: 'Check indexing health', body: 'Review keyword rankings and indexing health for your SEO pages.', details: { title: 'Keyword rankings', empty: 'No keywords tracked yet.', rows: (rankings.latestByKeyword || []).map((r) => ({ id: r.keyword, title: r.keyword, subtitle: r.found ? `Position #${r.position}` : 'Not found in returned results' })) } }}
          services={[{ label: 'Refresh', description: 'Reload SEO data and rankings', onClick: () => { loadData(); loadRankings(); } }]}
        />
          {refreshing && <p role="status" className="mb-3 text-xs text-slate-600 motion-safe:animate-pulse">{t('seo_dashboard.syncing')}</p>}

      <div className="rounded-xl border border-soft bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-5 py-4">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900">
              <FaChartBar className="text-primary-600" /> {t('seo_dashboard.ranking_history')}
            </h3>
            <p className="mt-1 text-xs text-gray-500">
              {t('seo_dashboard.ranking_note')}
            </p>
          </div>
          <button
            onClick={handleRankingCheck}
            disabled={checkingRankings}
            className="btn btn-primary gap-2"
          >
            <FaSyncAlt className={checkingRankings ? 'animate-spin' : ''} />
            {checkingRankings ? t('seo_dashboard.checking_google') : t('seo_dashboard.check_google')}
          </button>
        </div>

        {rankings.latestByKeyword.length > 0 && (
          <div className="grid gap-3 border-b border-gray-100 p-5 sm:grid-cols-2 xl:grid-cols-3">
            {rankings.latestByKeyword.map((ranking) => (
              <div key={ranking._id} className="rounded-lg bg-gray-50 p-4">
                <p className="truncate text-xs font-medium text-gray-600" title={ranking.keyword}>
                  {ranking.keyword}
                </p>
                <p className="mt-1 text-xs text-gray-600">{ranking.searchLocation||ranking.searchCountry} · {ranking.searchLanguage}{ranking.movement!=null?` · Movement: ${ranking.movement>0?'+':''}${ranking.movement}`:''}</p>
                <p className={`mt-2 text-2xl font-bold ${ranking.found ? 'text-green-600' : 'text-gray-500'}`}>
                  {ranking.found ? `#${ranking.position}` : (ranking.resultsReturned!=null?`Not found in ${ranking.resultsReturned} returned results`:'Not found in returned results')}
                </p>
              </div>
            ))}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50 text-left text-xs font-semibold uppercase text-gray-500">
                <th className="px-5 py-3">{t('seo_dashboard.keyword')}</th>
                <th className="px-5 py-3">{t('seo_dashboard.position')}</th>
                <th className="px-5 py-3">{t('seo_dashboard.google_result')}</th>
                <th className="px-5 py-3">{t('seo_dashboard.checked')}</th>
              </tr>
            </thead>
            <tbody>
              {rankings.history.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-gray-500">
                    {t('seo_dashboard.no_rankings')}
                  </td>
                </tr>
              ) : rankings.history.map((ranking) => (
                <tr key={ranking._id} className="border-b border-gray-50 hover:bg-gray-50">
                  <td className="px-5 py-3 font-medium text-gray-900">{ranking.keyword}</td>
                  <td className="px-5 py-3">
                    <span className={`font-semibold ${ranking.found ? 'text-green-600' : 'text-gray-500'}`}>
                      {ranking.found ? `#${ranking.position}` : (ranking.resultsReturned!=null?`Not found in ${ranking.resultsReturned} returned results`:'Not found in returned results')}
                    </span>
                  </td>
                  <td className="max-w-xs px-5 py-3">
                    {ranking.resultUrl ? (
                      <a
                        href={ranking.resultUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 truncate text-primary-600 hover:underline"
                        title={ranking.resultTitle || ranking.resultUrl}
                      >
                        {ranking.resultTitle || ranking.resultUrl}
                        <FaExternalLinkAlt className="shrink-0 text-[10px]" />
                      </a>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-5 py-3 text-gray-500">
                    {ranking.checkedAt ? new Date(ranking.checkedAt).toLocaleString() : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border border-soft bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-5 py-4">
          <h3 className="text-sm font-semibold text-gray-900">{t('seo_dashboard.state_coverage')}</h3>
          <div className="relative max-w-xs">
            <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={stateSearch} onChange={(e) => setStateSearch(e.target.value)}
              placeholder={t('seo_dashboard.search_states')}
              className="input pl-9 py-1.5 text-sm"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50 text-left text-xs font-semibold uppercase text-gray-500">
                <th className="px-5 py-3">{t('seo_dashboard.col_state')}</th>
                <th className="px-5 py-3">{t('seo_dashboard.col_slug')}</th>
                <th className="px-5 py-3">{t('seo_dashboard.col_properties')}</th>
                <th className="px-5 py-3">{t('seo_dashboard.col_seo_url')}</th>
                <th className="px-5 py-3">{t('seo_dashboard.col_status')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredStates.length === 0 ? (
                <tr><td colSpan={5} className="px-5 py-8 text-center text-gray-500">{t('seo_dashboard.no_states')}</td></tr>
              ) : filteredStates.map((s) => (
                <tr key={s.id} className="border-b border-gray-50 transition hover:bg-gray-50">
                  <td className="px-5 py-3 font-medium text-gray-900">{s.state_name}</td>
                  <td className="px-5 py-3 text-gray-500 font-mono text-xs">{s.state_slug}</td>
                  <td className="px-5 py-3">
                    <span className={`font-semibold ${s.property_count > 0 ? 'text-green-600' : 'text-gray-400'}`}>
                      {s.property_count}
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    <a
                      href={`/nigeria/${s.state_slug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 text-primary-600 hover:underline"
                    >
                      /nigeria/{s.state_slug} <FaExternalLinkAlt className="text-[10px]" />
                    </a>
                  </td>
                  <td className="px-5 py-3">
                    {s.property_count > 0 ? (
                      <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-700">{t('seo_dashboard.badge_active')}</span>
                    ) : (
                      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-500">{t('seo_dashboard.badge_no_properties')}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <SeoIntelligencePanel />

      {showSitemap && sitemapXml && (
        <div className="rounded-xl border border-soft bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
            <h3 className="text-sm font-semibold text-gray-900">{t('seo_dashboard.sitemap_xml')}</h3>
            <button onClick={() => setShowSitemap(false)} className="text-sm text-gray-500 hover:text-gray-700">{t('seo_dashboard.close')}</button>
          </div>
          <div className="max-h-96 overflow-auto p-5">
            <pre className="rounded-lg bg-gray-50 p-4 text-xs text-gray-700 whitespace-pre-wrap break-all">{sitemapXml}</pre>
          </div>
        </div>
      )}
    </div>
  );
};

export default SeoDashboard;
