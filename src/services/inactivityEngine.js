/**
 * Regelwerk für die automatische Erinnerung bei Abweichungen und ungeplanter
 * Inaktivität (FA-07). Wertet überfällige Lernblöcke sowie die Tage seit der
 * letzten erfassten Lernzeit gegen den konfigurierbaren Schwellwert (0–30 Tage) aus
 * und liefert strukturierte Hinweise für Dashboard-Banner und Benachrichtigungsglocke.
 */
import { DateUtils } from '../utils/dateUtils.js';

export const InactivityEngine = {
  /**
   * Analysiert den Mandanten-Datenbestand und erzeugt Hinweise sowie eine
   * eindeutige Signatur für konsistentes „Als gelesen markieren“.
   * @param {object} data - Geladener Mandanten-Datensatz aus dem DataService.
   * @returns {{
   *   hasAlerts: boolean,
   *   overdueItems: Array<object>,
   *   lastLogDate: string|null,
   *   daysSinceLastActivity: number|null,
   *   threshold: number,
   *   alerts: Array<{ type: 'overdue'|'pause', title: string, detail: string }>,
   *   signature: string,
   * }}
   */
  evaluate(data) {
    const today = DateUtils.getTodayISO();
    const threshold = Number(data?.settings?.inactivityThresholdDays ?? 3);

    // Alle offenen Lerneinheiten mit Termin vor heute chronologisch sortieren
    const overdueItems = (data?.planItems || [])
      .filter((item) => item.status !== 'done' && DateUtils.isValidISO(item.date) && item.date < today)
      .sort((a, b) => a.date.localeCompare(b.date));

    // Nur Buchungen bis einschließlich heute berücksichtigen
    const validPastLogs = (data?.studyLogs || [])
      .filter((log) => DateUtils.isValidISO(log.date) && log.date <= today);

    let lastLogDate = null;
    let daysSinceLastActivity = null;

    if (validPastLogs.length > 0) {
      lastLogDate = validPastLogs.reduce(
        (latest, log) => (log.date > latest ? log.date : latest),
        validPastLogs[0].date
      );
      daysSinceLastActivity = Math.max(0, DateUtils.diffDays(lastLogDate, today));
    } else if ((data?.modules || []).length > 0) {
      // Kein sofortiger Fehlalarm für neue Konten: erst warnen, wenn der Schwellwert seit Anlage erreicht ist
    const oldestStart =
            (data.modules || [])
              .map((mod) => DateUtils.toLocalDateISO(mod.createdAt))
              .filter(Boolean)
              .sort()[0] ||
            DateUtils.toLocalDateISO(data.createdAt) ||
            today;

      daysSinceLastActivity = Math.max(0, DateUtils.diffDays(oldestStart, today));
    }

    const isInactiveByTime = daysSinceLastActivity !== null && daysSinceLastActivity >= threshold;
    const alerts = [];

    if (overdueItems.length > 0) {
      alerts.push({
        type: 'overdue',
        title: `${overdueItems.length} geplante${overdueItems.length === 1 ? 'r Lernblock' : ' Lernblöcke'} überfällig`,
        detail: `Ältester offener Termin: ${DateUtils.formatDE(overdueItems[0].date)} (${overdueItems[0].title}).`,
      });
    }

    if (isInactiveByTime) {
      const detail = lastLogDate
        ? `Seit ${daysSinceLastActivity} ${daysSinceLastActivity === 1 ? 'Tag' : 'Tagen'} keine Lernzeit erfasst (Schwellwert: ${threshold} ${threshold === 1 ? 'Tag' : 'Tage'}).`
        : `Noch keine Lernzeit gebucht (Schwellwert: ${threshold} ${threshold === 1 ? 'Tag' : 'Tage'}) – starten Sie Ihre erste fokussierte Sitzung.`;
      alerts.push({
        type: 'pause',
        title: 'Ungeplante Lernpause erkannt',
        detail,
      });
    }

    const signature = alerts.map((a) => `${a.type}:${a.title}:${a.detail}`).join('|');

    return {
      hasAlerts: alerts.length > 0,
      overdueItems,
      lastLogDate,
      daysSinceLastActivity,
      threshold,
      alerts,
      signature,
    };
  },
};