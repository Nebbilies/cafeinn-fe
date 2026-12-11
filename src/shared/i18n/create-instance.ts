import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import vi from './locales/vi/common.json';
import en from './locales/en/common.json';
import viReports from './locales/vi/reports.json';
import enReports from './locales/en/reports.json';
import viPayments from './locales/vi/payments.json';
import enPayments from './locales/en/payments.json';
import viTables from './locales/vi/tables.json';
import enTables from './locales/en/tables.json';
import { defaultLocale, locales, type Locale } from './config';

export function createI18n(locale: Locale) {
  const instance = createInstance();
  void instance.use(initReactI18next).init({
    resources: {
      vi: { common: vi, reports: viReports, payments: viPayments, tables: viTables },
      en: { common: en, reports: enReports, payments: enPayments, tables: enTables },
    },
    lng: locale,
    fallbackLng: defaultLocale,
    supportedLngs: [...locales],
    defaultNS: 'common',
    initAsync: false,
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });
  return instance;
}
