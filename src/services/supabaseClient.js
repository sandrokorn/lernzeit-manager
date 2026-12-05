/**
 * Initialisiert den zentralen Supabase-Client für das gesamte Frontend.
 * Durch die Kapselung in dieser Datei müssen andere Module keine
 * Verbindungsdetails kennen und greifen über eine gemeinsame Instanz zu.
 */
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { APP_CONFIG } from '../config.js';

/**
 * Prüft vor dem Aufbau einer Verbindung, ob in src/config.js echte
 * Projekt-Zugangsdaten hinterlegt wurden (Schutz vor Platzhalter-Werten).
 * @returns {boolean}
 */
export function isSupabaseConfigured() {
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = APP_CONFIG;
  return (
    typeof SUPABASE_URL === 'string' &&
    SUPABASE_URL.startsWith('https://') &&
    !SUPABASE_URL.includes('HIER_') &&
    typeof SUPABASE_PUBLISHABLE_KEY === 'string' &&
    SUPABASE_PUBLISHABLE_KEY.length > 20 &&
    !SUPABASE_PUBLISHABLE_KEY.includes('HIER_')
  );
}

/**
 * Gemeinsame Supabase-Instanz mit automatischer JWT-Session-Verwaltung.
 * Bleibt null, falls die Konfiguration noch nicht ausgefüllt wurde.
 */
export const supabase = isSupabaseConfigured()
  ? createClient(APP_CONFIG.SUPABASE_URL, APP_CONFIG.SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null;