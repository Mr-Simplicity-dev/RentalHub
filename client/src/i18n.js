import languageSkillsTranslations from './i18n/languageSkillsTranslations';
import legalCasesTranslations from './i18n/legalCasesTranslations';
import registrationDraftTranslations from './i18n/registrationDraftTranslations';
import volunteerTranslations from './i18n/volunteerTranslations';
import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import en from "./i18n/en.json";
import tourTranslations from './i18n/tourTranslations';
import dashboardUxTranslations from './i18n/dashboardUxTranslations';

const SUPPORTED_LANGUAGES = ['en', 'ru', 'fr', 'ar', 'zh', 'ha', 'yo', 'ig'];
const localeLoaders = {
  ru: () => import('./i18n/ru.json'), fr: () => import('./i18n/fr.json'),
  ar: () => import('./i18n/ar.json'), zh: () => import('./i18n/zh.json'),
  ha: () => import('./i18n/ha.json'), yo: () => import('./i18n/yo.json'),
  ig: () => import('./i18n/ig.json'),
};
const mergeLocale = (locale, language) => ({
  ...locale, legalCases: legalCasesTranslations[language], registrationDraft: registrationDraftTranslations[language],
  support: { ...locale.support, ...languageSkillsTranslations[language].support },
  careers: { ...locale.careers, ...volunteerTranslations[language], ...languageSkillsTranslations[language].careers },
  ...dashboardUxTranslations[language], tour: tourTranslations[language],
});
const lazyLocaleBackend = {
  type: 'backend',
  init() {},
  read(language, _namespace, callback) {
    const load = localeLoaders[language];
    if (!load) return callback(null, language === 'en' ? mergeLocale(en, 'en') : {});
    load().then(module => callback(null, mergeLocale(module.default, language)), error => callback(error, false));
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
  resources: {
    en: { translation: mergeLocale(en, 'en') },
  },
  lng: getInitialLanguage(),
  fallbackLng: "en",
  supportedLngs: SUPPORTED_LANGUAGES,
  load: 'languageOnly',
  partialBundledLanguages: true,
  react: { useSuspense: false },
  interpolation: { escapeValue: false }
});

export default i18n;
