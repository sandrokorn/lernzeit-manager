/**
 * Zentrale Laufzeitkonfiguration und Konstanten des Lernzeit-Managers (IU · ISEF01).
 * Sicherheitshinweis (QA-04): Im Frontend wird ausschließlich der öffentliche Supabase 
 * Publishable Key (ehem. Anon Key) genutzt. Die Mandantentrennung erzwingt PostgreSQL 
 * serverseitig über Row-Level Security (RLS) und JWT.
 */
export const APP_CONFIG = Object.freeze({
  SUPABASE_URL: 'https://typmbffmlklgvadyuxfn.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_QnOtqswpQ0Pv9NtVcgrtDQ_gzkSUUDB',
  APP_VERSION: '0.2.0',
  THEME_STORAGE_KEY: 'lzm_theme_v1',
});

export const MODULE_COLORS = Object.freeze([
  '#0369A1', '#0284C7', '#EA580C', '#D97706',
  '#0D9488', '#4F46E5', '#475569', '#075985',
]);

export const EXAM_TYPES = Object.freeze(['Klausur', 'Projektbericht', 'Hausarbeit', 'Fallstudie']);
export const MODULE_STATUSES = Object.freeze(['open', 'in_progress', 'done']);
export const LOG_SOURCES = Object.freeze(['stopwatch', 'manual']);

export const LIMITS = Object.freeze({
  MIN_CAPACITY: 5,
  MAX_CAPACITY: 250,
  MIN_THRESHOLD: 0,
  MAX_THRESHOLD: 30,
  MIN_ECTS: 1,
  MAX_ECTS: 30,
  MIN_WORKLOAD: 1,
  MAX_WORKLOAD: 900,
  MIN_PLAN_MINUTES: 5,
  MAX_PLAN_MINUTES: 720,
  MIN_LOG_MINUTES: 1,
  MAX_LOG_MINUTES: 1440,
  MAX_MATRIX_HOURS: 250,
  HORIZON_MONTHS: 6,
});

export const VIEW_META = Object.freeze({
  dashboard: {
    title: 'Dashboard',
    subtitle: 'Zielerreichung, Soll-Ist-Vergleich und Aktivitätsstatus',
    prHint: 'PR #5 (FA-06 & FA-07)',
  },
  planning6m: {
    title: '6-Monats-Ziele & Grobplanung',
    subtitle: 'Module anlegen und Workload realistisch auf 6 Monate verteilen',
    prHint: 'PR #3 (FA-01 & FA-02)',
  },
  monthly: {
    title: 'Monats-Detailplanung',
    subtitle: 'Feinplanung konkreter Lerneinheiten und Zwischenziele',
    prHint: 'PR #3 (FA-03)',
  },
  stopwatch: {
    title: 'Stoppuhr & Zeiterfassung',
    subtitle: 'Ungestörte Lernzeit sekundengenau erfassen oder nachbuchen',
    prHint: 'PR #4 (FA-04)',
  },
  goals: {
    title: 'Lernziele & Erfolge',
    subtitle: 'Statusverwaltung aller Endziele und Meilensteine',
    prHint: 'PR #4 (FA-05)',
  },
});

export const DEMO_EMAILS = Object.freeze([
  'anna.muster@example.org',
  'max.beispiel@example.org',
]);