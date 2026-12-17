import i18n from "i18next";
import { initReactI18next } from "react-i18next";

const SUPPORTED_LANGUAGES = ['en', 'ru', 'fr', 'ar', 'zh', 'ha', 'yo', 'ig'];
// Every locale (English included) and the per-language extras load on
// demand, so no translation bundle bloats the entry chunk.
const localeLoaders = {
  en: () => import('./i18n/en.json'),
  ru: () => import('./i18n/ru.json'), fr: () => import('./i18n/fr.json'),
  ar: () => import('./i18n/ar.json'), zh: () => import('./i18n/zh.json'),
  ha: () => import('./i18n/ha.json'), yo: () => import('./i18n/yo.json'),
  ig: () => import('./i18n/ig.json'),
};
const extrasLoaders = [
  () => import('./i18n/languageSkillsTranslations'),
  () => import('./i18n/legalCasesTranslations'),
  () => import('./i18n/registrationDraftTranslations'),
  () => import('./i18n/volunteerTranslations'),
  () => import('./i18n/tourTranslations'),
  () => import('./i18n/dashboardUxTranslations'),
];
const mergeLocale = (locale, language, [languageSkills, legalCases, registrationDraft, volunteer, tour, dashboardUx]) => ({
  ...locale, legalCases: legalCases[language], registrationDraft: registrationDraft[language],
  support: { ...locale.support, ...languageSkills[language].support },
  careers: { ...locale.careers, ...volunteer[language], ...languageSkills[language].careers },
  ...dashboardUx[language], tour: tour[language],
});
const lazyLocaleBackend = {
  type: 'backend',
  init() {},
  read(language, _namespace, callback) {
    const load = localeLoaders[language];
    if (!load) return callback(null, {});
    Promise.all([load(), ...extrasLoaders.map((fn) => fn())])
      .then(([module, ...extras]) => callback(null, mergeLocale(module.default, language, extras.map((m) => m.default))))
      .catch((error) => callback(error, false));
  },
};

const getInitialLanguage = () => {
  if (typeof window === 'undefined') return 'en';
  const storedLanguage = window.localStorage.getItem('rentalhub_language');
  const normalizedLanguage = String(storedLanguage || '').split('-')[0].toLowerCase();
  return SUPPORTED_LANGUAGES.includes(normalizedLanguage)
    ? normalizedLanguage
    : 'en';
};

i18n.use(lazyLocaleBackend).use(initReactI18next).init({
  lng: getInitialLanguage(),
  fallbackLng: "en",
  supportedLngs: SUPPORTED_LANGUAGES,
  load: 'languageOnly',
  partialBundledLanguages: true,
  react: { useSuspense: false },
  interpolation: { escapeValue: false }
});

export default i18n;
