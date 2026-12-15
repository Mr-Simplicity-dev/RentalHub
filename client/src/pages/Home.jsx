import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { propertyService } from '../services/propertyService';
import PropertyCard from '../components/properties/PropertyCard';
import Loader from '../components/common/Loader';
import AdSpace from '../components/common/AdSpace';
import ShareMenu from '../components/common/ShareMenu';
import { FaSearch, FaHome, FaCheckCircle, FaShieldAlt, FaMobileAlt, FaArrowRight, FaMapMarkerAlt, FaChevronDown, FaChevronUp, FaPlay } from 'react-icons/fa';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../hooks/useAuth';
import FloatingContactWidget from '../components/common/FloatingContactWidget';
import WhatsAppBotWidget from '../components/common/WhatsAppBotWidget';
import api from '../services/api';
import './Home.css';

const CommercialVideoShowcase = lazy(() => import('../components/promo/CommercialVideoShowcase'));
const ProductDemoCommercial = lazy(() => import('../components/promo/ProductDemoCommercial'));
const PROPERTY_REQUEST_URL = '/properties?request=1#tenant-request';

const HUBSPOT_LANG_MAP = {
  en: 'en',
  ar: 'ar',
  ru: 'ru',
  fr: 'fr',
  zh: 'zh-cn',
  'zh-CN': 'zh-cn',
};

const DEFAULT_POPULAR_LOCATIONS = [
  { id: 25, state_id: 25, state_name: 'Lagos', property_count: 0 },
  { id: 1, state_id: 1, state_name: 'Abuja', property_count: 0 },
  { id: 33, state_id: 33, state_name: 'Rivers', property_count: 0 },
  { id: 31, state_id: 31, state_name: 'Oyo', property_count: 0 },
  { id: 20, state_id: 20, state_name: 'Kano', property_count: 0 },
  { id: 15, state_id: 15, state_name: 'Enugu', property_count: 0 },
];

const Home = () => {
  const { t, i18n } = useTranslation();
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [savedPropertyIds, setSavedPropertyIds] = useState([]);

  const [featuredProperties, setFeaturedProperties] = useState([]);
  const [promoVideoLanguage, setPromoVideoLanguage] = useState('en');
  const [popularLocations, setPopularLocations] = useState(DEFAULT_POPULAR_LOCATIONS);
  const [showAllStates, setShowAllStates] = useState(false);
  const [treatedCases, setTreatedCases] = useState(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [showTour, setShowTour] = useState(false);
  const pageRef = useRef(null);

  const appDownloadPageUrl = '/download';
  const iosAppUrl = process.env.REACT_APP_IOS_APP_URL || '';

  const loadData = useCallback(async () => {
    const [featured, locations] = await Promise.allSettled([
      propertyService.getFeaturedProperties(3),
      propertyService.getPopularLocations(37),
    ]);

    if (featured.status === 'fulfilled' && featured.value?.success && Array.isArray(featured.value.data)) {
      setFeaturedProperties(featured.value.data);
    }
    if (locations.status === 'fulfilled' && locations.value?.success && Array.isArray(locations.value.data) && locations.value.data.length) {
      setPopularLocations(locations.value.data);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!isAuthenticated) {
      setSavedPropertyIds([]);
      return undefined;
    }
    let active = true;
    propertyService
      .getSavedProperties({ limit: 100 })
      .then((res) => {
        if (!active) return;
        const rows = Array.isArray(res?.data) ? res.data : [];
        setSavedPropertyIds(rows.map((item) => item.id));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const handleToggleSaveProperty = async (propertyId) => {
    if (!isAuthenticated) {
      toast.info(t('properties.login_to_save', 'Please log in to save properties'));
      navigate('/login');
      return;
    }
    const alreadySaved = savedPropertyIds.includes(propertyId);
    try {
      if (alreadySaved) {
        await propertyService.unsaveProperty(propertyId);
        setSavedPropertyIds((prev) => prev.filter((id) => id !== propertyId));
        toast.success(t('properties.removed_favorite', 'Removed from saved properties'));
      } else {
        await propertyService.saveProperty(propertyId);
        setSavedPropertyIds((prev) => (prev.includes(propertyId) ? prev : [...prev, propertyId]));
        toast.success(t('properties.saved_favorite', 'Property saved to favorites'));
      }
    } catch (error) {
      toast.error(t('properties.save_failed', 'Could not update saved property'));
    }
  };

  useEffect(() => {
    let isMounted = true;

    const loadTreatedCases = async () => {
      try {
        const response = await api.get('/legal/treated-cases');
        if (isMounted) {
          setTreatedCases(response.data?.data || null);
        }
      } catch (error) {
        console.error('Error loading legal treated cases:', error);
      }
    };

    loadTreatedCases();
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!window.IntersectionObserver || window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
      return undefined;
    }

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.dataset.homeRevealed = 'true';
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.13 });

    pageRef.current?.querySelectorAll('[data-home-reveal]:not([data-home-revealed])')
      .forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [loading, featuredProperties, popularLocations, showAllStates]);

  const shareAppUrl = typeof window !== 'undefined'
    ? `${window.location.origin}/mobile-app`
    : 'https://rentalhub.com.ng/mobile-app';
  const shareAppText = t('home.share_app_text');

  useEffect(() => {
    // Sync HubSpot language with i18next
    const hubspotLang =
      HUBSPOT_LANG_MAP[i18n.language] ||
      HUBSPOT_LANG_MAP[i18n.language?.split('-')[0]] ||
      'en';

    window.hsConversationsSettings = {
      language: hubspotLang,
    };

    // Load HubSpot embed script once
    if (!document.getElementById('hs-script-loader')) {
      const script = document.createElement('script');
      script.type = 'text/javascript';
      script.id = 'hs-script-loader';
      script.async = true;
      script.defer = true;
      script.src = '//js-eu1.hs-scripts.com/147691769.js';
      document.body.appendChild(script);
    } else if (window.HubSpotConversations) {
      window.HubSpotConversations.widget.refresh();
    }
  }, [i18n.language]);

  const handleSearch = (e) => {
    e.preventDefault();
    const params = new URLSearchParams({ search: searchQuery.trim() });
    navigate('/properties?' + params);
  };

  const features = [
    {
      icon: <FaShieldAlt className="text-2xl" />,
      title: t('home.features.verified.title'),
      text: t('home.features.verified.text'),
    },
    {
      icon: <FaHome className="text-2xl" />,
      title: t('home.features.wide.title'),
      text: t('home.features.wide.text'),
    },
    {
      icon: <FaCheckCircle className="text-2xl" />,
      title: t('home.features.easy.title'),
      text: t('home.features.easy.text'),
    },
  ];

  return (
    <div ref={pageRef} className="home-page">
      <section className="home-hero" aria-labelledby="home-title">
        <picture>
          <source media="(max-width: 640px)" srcSet="/hero-abuja-mobile.webp" />
          <img className="home-hero-photo" src="/hero-abuja.webp" width="1536" height="1024" alt="" fetchPriority="high" />
        </picture>
        <div className="home-hero-shade" aria-hidden="true" />
        <div className="home-frame home-hero-inner">
          <div className="home-hero-copy">
            <h1 id="home-title">{t('home.hero_title')}</h1>
            <span className="home-hero-rule" aria-hidden="true" />
            <p className="home-hero-subtitle">{t('home.hero_subtitle')}</p>
            <form onSubmit={handleSearch} role="search" className="home-search">
              <label className="home-search-field">
                <FaSearch aria-hidden="true" />
                <span className="sr-only">{t('home.search_placeholder')}</span>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder={t('home.search_placeholder')}
                />
              </label>
              <button type="submit" className="home-gold-button">{t('home.search')}</button>
            </form>
            <div className="home-hero-links">
              <Link to={PROPERTY_REQUEST_URL}>{t('home.submit_request')}</Link>
              <Link to="/cases">{t('legalCases.title')}</Link>
            </div>
          </div>
        </div>
      </section>

      <section className="home-section" aria-labelledby="home-featured-title">
        <div className="home-frame">
          <div className="home-section-heading">
            <h2 id="home-featured-title" className="home-section-title" data-home-reveal>
              {t('home.featured_title')}
            </h2>
            <Link
              to="/properties?featured=true"
              className="group inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-primary-600 transition-all duration-300 hover:text-primary-700"
            >
              {t('home.view_all')} <FaArrowRight className="transition-transform duration-300 group-hover:translate-x-1" />
            </Link>
          </div>

          {loading ? (
            <div className="home-featured-grid" role="status">
              <span className="sr-only">{t('common.loading', 'Loading…')}</span>
              {[1, 2, 3].map((item) => <div key={item} className="home-card-placeholder" aria-hidden="true" />)}
            </div>
          ) : featuredProperties.length > 0 ? (
            <div className="home-featured-grid">
              {featuredProperties.map((property, index) => (
                <div
                  key={property?.id ?? `featured-${index}`}
                  className="home-featured-card"
                  data-home-reveal
                  data-home-stagger={index}
                >
                  <PropertyCard
                    property={property}
                    showSaveButton={true}
                    isSaved={savedPropertyIds.includes(property.id)}
                    onSave={handleToggleSaveProperty}
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="home-empty">
              <p>{t('home.explore_all_listings', 'Explore verified rentals across Nigeria.')}</p>
              <div>
                <Link to="/properties">{t('home.browse_properties', 'Browse All Properties')}</Link>
                <Link to={PROPERTY_REQUEST_URL}>{t('home.submit_request')}</Link>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="home-section home-locations" aria-labelledby="home-locations-title">
        <div className="home-frame">
          <div className="home-section-heading">
            <div>
              <h2 id="home-locations-title" className="home-section-title" data-home-reveal>
                {t('home.popular_locations')}
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                {t('home.popular_locations_subtitle', 'Browse verified rental homes and apartments across Nigerian states')}
              </p>
            </div>
            <Link
              to="/nigeria"
              className="group inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-primary-600 transition-all duration-300 hover:text-primary-700"
            >
              {t('home.all_states_directory', 'All States & LGAs')} <FaArrowRight className="transition-transform duration-300 group-hover:translate-x-1" />
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
            {((popularLocations && popularLocations.length > 0 ? popularLocations : DEFAULT_POPULAR_LOCATIONS)
              .slice(0, showAllStates ? popularLocations.length : 6)
            ).map((location, index) => {
              const stateId = location?.state_id || location?.id;
              const linkUrl = stateId ? `/properties?state_id=${stateId}` : '/properties';
              return (
                <Link
                  key={stateId ?? location?.state_name ?? `loc-${index}`}
                  to={linkUrl}
                  className="home-location-card"
                >
                  <div className="home-location-icon" aria-hidden="true">
                    <FaMapMarkerAlt />
                  </div>
                  <h3 className="font-semibold text-slate-900">
                    {location?.state_name ?? t('home.unknown')}
                  </h3>
                  <p className="mt-1 text-sm text-slate-600">
                    {location?.property_count ?? 0} {t('home.properties')}
                  </p>
                </Link>
              );
            })}
          </div>

          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-4">
            {popularLocations.length > 6 && (
              <button
                type="button"
                onClick={() => setShowAllStates((prev) => !prev)}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition-all hover:border-primary-300 hover:text-primary-700 hover:shadow"
              >
                {showAllStates ? (
                  <>
                    <span>{t('home.show_top_locations', 'Show Top 6 Locations')}</span>
                    <FaChevronUp className="text-xs" />
                  </>
                ) : (
                  <>
                    <span>{t('home.show_more_states', `Show All States (${popularLocations.length} States & FCT)`)}</span>
                    <FaChevronDown className="text-xs" />
                  </>
                )}
              </button>
            )}
            <Link
              to="/nigeria"
              className="inline-flex items-center gap-2 rounded-xl bg-primary-50 px-5 py-2.5 text-sm font-semibold text-primary-700 transition-colors hover:bg-primary-100"
            >
              <span>{t('home.browse_nigeria_directory', 'Browse Full Nigeria Directory')}</span>
              <FaArrowRight className="text-xs" />
            </Link>
          </div>
        </div>
      </section>

      <section className="home-trust">
        <ul className="home-frame home-trust-list">
          {features.map(({ icon, title, text }) => (
            <li key={title}>
              <span aria-hidden="true">{icon}</span>
              <div><h2 data-home-reveal>{title}</h2><p>{text}</p></div>
            </li>
          ))}
        </ul>
      </section>

      <AdSpace placement="home_top" variant="marquee" className="bg-white" />
      <AdSpace placement="home_featured" variant="marquee" className="bg-white" />

      <section id="commercial-showcase" className="home-tour" aria-labelledby="home-tour-title">
        <div className="home-frame home-tour-intro">
          <img src="/promo-videos/posters/flagship-16x9.jpg" alt="" loading="lazy" decoding="async" width="320" height="180" />
          <div>
            <h2 id="home-tour-title" className="home-section-title">{t('home.tour_title')}</h2>
            <div className="home-tour-actions">
              <button type="button" className="home-gold-button" aria-expanded={showTour} aria-controls="home-tour-content" onClick={() => setShowTour((open) => !open)}>
                {showTour ? <FaChevronUp aria-hidden="true" /> : <FaPlay aria-hidden="true" />}
                {showTour ? t('home.close_tour') : t('home.watch_tour')}
              </button>
              <Link to="/promo">{t('home.open_promo_studio')}</Link>
            </div>
          </div>
        </div>
        <div id="home-tour-content" hidden={!showTour}>
          {showTour && (
            <Suspense fallback={<Loader />}>
                <div className="container mx-auto px-4 max-w-7xl mb-8">
                  <ProductDemoCommercial />
                </div>
                <div className="container mx-auto max-w-7xl px-4 mb-6">
                  <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#0C244E]/70 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-semibold text-white">Promo video language</p>
                      <p className="text-xs text-slate-300">
                        Changes only this promotional video. It does not change the app language.
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2 text-sm text-slate-200">
                      <span className="sr-only">Select promo video language</span>
                      <select
                        value={promoVideoLanguage}
                        onChange={(e) => setPromoVideoLanguage(e.target.value)}
                        aria-label="Select promo video language"
                        className="rounded-lg border border-white/20 bg-[#071A3D] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#C89B3C] [&>option]:text-slate-900"
                      >
                        <option value="en">English</option>
                        <option value="ha">Hausa</option>
                        <option value="ig">Igbo</option>
                        <option value="yo">Yoruba</option>
                      </select>
                    </label>
                  </div>
                </div>
                <CommercialVideoShowcase
                  isStandalone={false}
                  promoLanguage={promoVideoLanguage}
                  onPromoLanguageChange={setPromoVideoLanguage}
                />
            </Suspense>
          )}
        </div>
      </section>

      {treatedCases && (
        <section className="bg-slate-50 py-16">
          <div className="container mx-auto px-4">
            <div className="mx-auto max-w-5xl">
              <div className="mb-8 flex flex-col items-center gap-3 text-center">
                <FaShieldAlt className="text-3xl text-primary-600" aria-hidden="true" />
                <h2 className="text-2xl font-bold text-slate-900 sm:text-3xl">
                  {t('legalCases.title')}
                </h2>
                <p className="max-w-2xl text-slate-600">
                  {t('legalCases.intro')}
                </p>
              </div>

              <div className="mb-6 grid grid-cols-1 gap-4 text-center sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-2xl font-bold text-primary-600">{treatedCases.stats?.total_resolved || 0}</p>
                  <p className="text-sm text-slate-500">{t('home.solved_cases', 'Solved cases')}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-2xl font-bold text-primary-600">{treatedCases.stats?.tenant_against_landlord || 0}</p>
                  <p className="text-sm text-slate-500">{t('lawyers_directory.tenant_cases', 'Tenant cases')}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-2xl font-bold text-primary-600">{treatedCases.stats?.landlord_against_tenant || 0}</p>
                  <p className="text-sm text-slate-500">{t('lawyers_directory.landlord_cases', 'Landlord cases')}</p>
                </div>
              </div>

              {(treatedCases.cases || []).length > 0 ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {(treatedCases.cases || []).slice(0, 3).map((caseItem) => (
                    <div key={caseItem.id} className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4">
                      <FaCheckCircle className="mt-0.5 shrink-0 text-green-500" aria-hidden="true" />
                      <div>
                        <p className="font-semibold text-slate-900">
                          {caseItem.direction === 'tenant_landlord'
                            ? t('lawyers_directory.tenant_to_landlord', 'Tenant → landlord')
                            : t('lawyers_directory.landlord_to_tenant', 'Landlord → tenant')}
                        </p>
                        <p className="mt-1 text-sm text-slate-500">
                          {[caseItem.state, caseItem.resolved_at ? new Date(caseItem.resolved_at).toLocaleDateString() : null]
                            .filter(Boolean)
                            .join(' · ') || t('lawyers_directory.resolved_matter', 'Resolved matter')}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-center text-sm text-slate-500">
                  {t('home.no_solved_cases', 'No resolved cases to show yet.')}
                </p>
              )}

              <div className="mt-8 text-center">
                <Link
                  to="/cases"
                  className="inline-flex items-center gap-2 rounded-xl bg-primary-600 px-6 py-3 font-semibold text-white transition-colors hover:bg-primary-700"
                >
                  <FaShieldAlt aria-hidden="true" />
                  {t('legalCases.title')}
                </Link>
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="home-section home-bottom-cta">
        <div className="home-frame text-center">
          <h2 className="mb-4 text-3xl font-bold sm:text-4xl">
            {t('home.cta_title')}
          </h2>
          <p className="mx-auto mb-8 max-w-2xl text-lg text-primary-100">
            {t('home.cta_text')}
          </p>
          <div className="flex flex-col justify-center gap-3 sm:flex-row sm:gap-4">
            <Link
              to="/register"
              className="w-full rounded-xl bg-white px-8 py-3 font-semibold text-primary-700 transition-all duration-300 hover:-translate-y-0.5 hover:bg-gray-100 hover:shadow-lg sm:w-auto"
            >
              {t('home.get_started')}
            </Link>
            <Link
              to="/properties"
              className="w-full rounded-xl border-2 border-white px-8 py-3 font-semibold transition-all duration-300 hover:-translate-y-0.5 hover:bg-primary-700 hover:shadow-lg sm:w-auto"
            >
              {t('home.browse')}
            </Link>
          </div>

          <div className="mx-auto mt-8 max-w-3xl rounded-2xl border border-white/20 p-4 sm:p-5">
            <p className="mb-4 text-lg font-semibold text-white">{t('home.download_app_cta')}</p>
            <div className="flex flex-col justify-center gap-3 sm:flex-row sm:gap-4">
              <Link
                to={appDownloadPageUrl}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white px-8 py-3 font-semibold text-primary-700 transition-all duration-300 hover:-translate-y-0.5 hover:bg-gray-100 hover:shadow-lg sm:w-auto"
              >
                <FaMobileAlt />
                {t('home.download_android')}
              </Link>
              {iosAppUrl && (
                <a
                  href={iosAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border-2 border-white px-8 py-3 font-semibold transition-all duration-300 hover:-translate-y-0.5 hover:bg-primary-700 hover:shadow-lg sm:w-auto"
                >
                  <FaMobileAlt />
                  {t('home.download_iphone')}
                </a>
              )}
              <ShareMenu
                url={shareAppUrl}
                text={shareAppText}
                title="Amana RentalHub NG"
                buttonLabel={t('home.share_app')}
                buttonClassName="inline-flex w-full items-center justify-center gap-2 rounded-xl border-2 border-white px-8 py-3 font-semibold transition-all duration-300 hover:-translate-y-0.5 hover:bg-green-600 hover:shadow-lg sm:w-auto"
                headerLabel={`Share ${t('home.share_app')}`}
                copySuccessMessage="App link copied to clipboard"
              />
            </div>
          </div>
        </div>
      </section>

      <WhatsAppBotWidget />
      <FloatingContactWidget />
    </div>
  );
};

export default Home;
