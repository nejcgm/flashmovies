-- Migration: one GA4 purchase per paid Stripe Checkout Session, across browsers and devices.
-- The API inserts a row only after Stripe confirms the session is complete, paid, live mode,
-- and owned by the requesting user. The first insert wins; later returns get already_tracked.

CREATE TABLE IF NOT EXISTS ga_purchase_claims (
    stripe_checkout_session_id VARCHAR(255) PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    claimed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
