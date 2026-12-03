-- =============================================================================
-- LERNZEIT-MANAGER (IU · ISEF01) – INITIALES SEEDING (RFC 2606 DEMO-ACCOUNTS)
-- Datei: supabase/seed.sql
-- Voraussetzung: Beide Demo-Accounts existieren unter Authentication -> Users
-- =============================================================================

DO $$
DECLARE
    v_anna_id UUID;
    v_max_id  UUID;
BEGIN
    SELECT id INTO v_anna_id FROM auth.users WHERE email = 'anna.muster@example.org';
    SELECT id INTO v_max_id  FROM auth.users WHERE email = 'max.beispiel@example.org';

    IF v_anna_id IS NOT NULL THEN
        PERFORM public._seed_demo_account(v_anna_id, 'anna');
    ELSE
        RAISE NOTICE 'Account anna.muster@example.org nicht gefunden!';
    END IF;

    IF v_max_id IS NOT NULL THEN
        PERFORM public._seed_demo_account(v_max_id, 'max');
    ELSE
        RAISE NOTICE 'Account max.beispiel@example.org nicht gefunden!';
    END IF;
END;
$$;

-- Verifikation der eingespielten Datensätze je Mandant
SELECT
    p.full_name,
    p.monthly_capacity_hours AS monatsbudget_std,
    (SELECT COUNT(*) FROM public.modules m         WHERE m.user_id = p.id) AS module,
    (SELECT COUNT(*) FROM public.monthly_targets t WHERE t.user_id = p.id) AS monatsziele,
    (SELECT COUNT(*) FROM public.study_blocks b    WHERE b.user_id = p.id) AS lernbloecke,
    (SELECT COUNT(*) FROM public.study_sessions s  WHERE s.user_id = p.id) AS zeiteintraege
FROM public.profiles p
ORDER BY p.full_name;