CREATE TABLE IF NOT EXISTS password_resets (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS password_resets_user_idx ON password_resets(user_id);
-- Server-only access. In Supabase this also blocks direct Data API access.
DO $$
DECLARE tab text; role_name text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['locations','profiles','sessions','services','vehicles','bookings','booking_items','status_events','payments','refunds','webhook_events','loyalty_transactions','promotions','redemptions','notifications','reviews','audit_events','rate_limits','wash_photos','referrals','referral_vouchers','password_resets','app_migrations'] LOOP
    IF to_regclass('public.' || tab) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tab);
    FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', tab, role_name);
      END IF;
    END LOOP;
  END LOOP;
END $$;
