import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import vi from './locales/vi/common.json';
import en from './locales/en/common.json';
import viReports from './locales/vi/reports.json';
import enReports from './locales/en/reports.json';
import viExpenses from './locales/vi/expenses.json';
import enExpenses from './locales/en/expenses.json';
import viProfit from './locales/vi/profit.json';
import enProfit from './locales/en/profit.json';
import { defaultLocale, locales, type Locale } from './config';

export function createI18n(locale: Locale) {
  const instance = createInstance();
  void instance.use(initReactI18next).init({
    resources: { vi: { common: vi, reports: viReports, expenses: viExpenses, profit: viProfit }, en: { common: en, reports: enReports, expenses: enExpenses, profit: enProfit } },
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
