UPDATE locations SET settings=jsonb_set(settings, '{loyaltyTarget}', '10'::jsonb);
CREATE TABLE wash_photos(id text PRIMARY KEY, booking_id text NOT NULL REFERENCES bookings(id) ON DELETE CASCADE, stage text NOT NULL CHECK(stage IN ('before','after')), image text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(booking_id,stage));
CREATE TABLE referrals(referred_id text PRIMARY KEY REFERENCES profiles(id), referrer_id text NOT NULL REFERENCES profiles(id), rewarded_booking text REFERENCES bookings(id), CHECK(referred_id<>referrer_id));
CREATE TABLE referral_vouchers(code text PRIMARY KEY REFERENCES promotions(code), user_id text NOT NULL REFERENCES profiles(id), booking_id text NOT NULL REFERENCES bookings(id), UNIQUE(user_id,booking_id));
