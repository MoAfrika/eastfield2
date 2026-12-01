ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS whatsapp_service_updates boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS waitlist_entries (
  id text PRIMARY KEY,
  location_id text NOT NULL REFERENCES locations(id),
  user_id text NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  service_id text NOT NULL REFERENCES services(id),
  preferred_date date NOT NULL,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','offered','booked','cancelled','expired')),
  offered_start_at timestamptz,
  offered_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, preferred_date, service_id)
);
CREATE INDEX IF NOT EXISTS waitlist_queue ON waitlist_entries(location_id, preferred_date, status, created_at);

CREATE TABLE IF NOT EXISTS privacy_requests (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('access','correction','deletion')),
  details text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_review','completed','declined')),
  resolution text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS privacy_requests_open ON privacy_requests(status, created_at);

ALTER TABLE waitlist_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE privacy_requests ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.waitlist_entries, public.privacy_requests FROM %I', role_name);
    END IF;
  END LOOP;
END $$;
