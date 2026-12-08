const FEATURED_LISTING_PLAN_ID = 'featured_listing_30';
const FEATURED_LISTING_PRICE_NGN = 10000;
const FEATURED_LISTING_DURATION_DAYS = 30;

const FEATURED_LISTING_PLAN = {
  id: FEATURED_LISTING_PLAN_ID,
  name: 'Featured Listing - 30 Days',
  duration_days: FEATURED_LISTING_DURATION_DAYS,
  price: FEATURED_LISTING_PRICE_NGN,
  listings_count: 1,
  featured: true,
};

const normalizeFeaturedFlag = (value) => {
  if (value === true || value === 1) return true;
  return ['true', '1'].includes(String(value || '').toLowerCase());
};

const effectiveFeaturedExpression = (alias = 'p') =>
  `(${alias}.featured = TRUE AND (${alias}.featured_until IS NULL OR ${alias}.featured_until > CURRENT_TIMESTAMP))`;

const effectiveFeaturedSelect = (alias = 'p') =>
  `CASE WHEN ${effectiveFeaturedExpression(alias)} THEN TRUE ELSE FALSE END`;

const durationDays = (value) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : FEATURED_LISTING_DURATION_DAYS;
};

const grantFeaturedListing = async (db, { propertyId, userId, days, paymentId = null }) => {
  const result = await db.query(
    `UPDATE properties
        SET featured = TRUE,
            featured_until = GREATEST(COALESCE(featured_until, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP)
              + make_interval(days => $1::int),
            updated_at = CURRENT_TIMESTAMP
      WHERE id = $2
        AND landlord_id = $3
        AND deleted_at IS NULL
      RETURNING id, title, featured, featured_until, $4::integer AS payment_id`,
    [durationDays(days), propertyId, userId, paymentId]
  );
  return result.rows[0] || null;
};

const applyListingPlanToProperty = async (db, { planId, propertyId, userId, days, paymentId }) => {
  if (!propertyId) return null;

  if (planId === FEATURED_LISTING_PLAN_ID) {
    return grantFeaturedListing(db, {
      propertyId,
      userId,
      days,
      paymentId,
    });
  }

  const expiry = new Date();
  expiry.setDate(expiry.getDate() + durationDays(days));

  const result = await db.query(
    `UPDATE properties
        SET expires_at = $1,
            updated_at = CURRENT_TIMESTAMP
      WHERE id = $2
        AND landlord_id = $3
        AND deleted_at IS NULL
      RETURNING id, title, featured, featured_until, expires_at`,
    [expiry, propertyId, userId]
  );
  return result.rows[0] || null;
};

module.exports = {
  FEATURED_LISTING_PLAN_ID,
  FEATURED_LISTING_PRICE_NGN,
  FEATURED_LISTING_DURATION_DAYS,
  FEATURED_LISTING_PLAN,
  normalizeFeaturedFlag,
  effectiveFeaturedExpression,
  effectiveFeaturedSelect,
  grantFeaturedListing,
  applyListingPlanToProperty,
};
