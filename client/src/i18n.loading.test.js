import { expect, test } from 'vitest';
import i18n from './i18n';

test('every supported locale loads on demand and can return to English', async () => {
  const previous = i18n.language;
  try {
    for (const language of ['en', 'ru', 'fr', 'ar', 'zh', 'ha', 'yo', 'ig']) {
      await i18n.changeLanguage(language);
      expect(i18n.hasResourceBundle(language, 'translation')).toBe(true);
      const bundle = i18n.getResourceBundle(language, 'translation');
      expect(bundle.properties).toBeTruthy();
      expect(bundle.careers).toBeTruthy();
      expect(bundle.tour).toBeTruthy();
    }
    await i18n.changeLanguage('en');
    expect(i18n.resolvedLanguage).toBe('en');
  } finally { await i18n.changeLanguage(previous || 'en'); }
});
