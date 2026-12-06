-- Target the measured missing read-path indexes; preserve all existing indexes and data.
CREATE INDEX IF NOT EXISTS idx_property_photos_property_primary
  ON property_photos (property_id, is_primary DESC, id);

CREATE INDEX IF NOT EXISTS idx_notifications_user_history
  ON notifications (user_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON notifications (user_id) INCLUDE (type) WHERE is_read = FALSE;

CREATE INDEX IF NOT EXISTS idx_properties_market_recent
  ON properties (featured DESC, created_at DESC, id DESC)
  WHERE is_available = TRUE AND is_verified = TRUE;

CREATE INDEX IF NOT EXISTS idx_properties_market_state_recent
  ON properties (state_id, featured DESC, created_at DESC, id DESC)
  WHERE is_available = TRUE AND is_verified = TRUE;
