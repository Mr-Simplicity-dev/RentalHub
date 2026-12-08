const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {
  FEATURED_LISTING_PLAN,
  FEATURED_LISTING_PLAN_ID,
  FEATURED_LISTING_PRICE_NGN,
  applyListingPlanToProperty,
  effectiveFeaturedExpression,
  effectiveFeaturedSelect,
  grantFeaturedListing,
} = require('../config/utils/featuredListing');

const read = (relative) => fs.readFileSync(path.join(__dirname, '..', relative), 'utf8');

test('the public featured plan is ₦10,000 for 30 days', () => {
  assert.equal(FEATURED_LISTING_PLAN_ID, 'featured_listing_30');
  assert.equal(FEATURED_LISTING_PRICE_NGN, 10000);
  assert.equal(FEATURED_LISTING_PLAN.price, 10000);
  assert.equal(FEATURED_LISTING_PLAN.duration_days, 30);
  assert.equal(FEATURED_LISTING_PLAN.featured, true);
});

test('featured queries only count a featured property before featured_until', () => {
  assert.match(
    effectiveFeaturedExpression('p'),
    /p\.featured = TRUE AND \(p\.featured_until IS NULL OR p\.featured_until > CURRENT_TIMESTAMP\)/
  );
  assert.match(effectiveFeaturedSelect('p'), /^CASE WHEN /);
});

test('a featured purchase extends featured_until and never changes expires_at', async () => {
  let captured = null;
  const db = {
    query: async (sql, params) => {
      captured = { sql, params };
      return { rows: [{ id: 7, featured_until: '2026-02-01T00:00:00.000Z' }] };
    },
  };

  const result = await grantFeaturedListing(db, {
    propertyId: 7,
    userId: 3,
    days: 30,
    paymentId: 99,
  });

  assert.equal(result.id, 7);
  assert.match(captured.sql, /featured_until = GREATEST/);
  assert.match(captured.sql, /make_interval\(days => \$1::int\)/);
  assert.doesNotMatch(captured.sql, /expires_at/);
  assert.deepEqual(captured.params, [30, 7, 3, 99]);
});

test('non-featured listing plans still update the normal listing expiry', async () => {
  let captured = null;
  const db = {
    query: async (sql, params) => {
      captured = { sql, params };
      return { rows: [{ id: 7 }] };
    },
  };

  await applyListingPlanToProperty(db, {
    planId: 'single_listing_30',
    propertyId: 7,
    userId: 3,
    days: 30,
    paymentId: 99,
  });

  assert.match(captured.sql, /SET expires_at = \$1/);
  assert.doesNotMatch(captured.sql, /featured_until = GREATEST/);
});

test('Paystack listing callback returns to My Properties with a verifiable reference', () => {
  const src = read('services/paymentService.js');
  assert.match(src, /\/my-properties\?listing_reference=/);
  assert.match(src, /payment_type: "landlord_listing"/);
  assert.match(src, /listing_plan_id, listing_duration_days/);
});

test('the webhook applies the listing entitlement from the stored payment type', () => {
  const src = read('services/paymentService.js');
  assert.match(src, /if \(storedPayment\.payment_type === "landlord_listing"\)/);
  assert.match(src, /applyListingPlanToProperty\(db, \{/);
});

test('bank transfer listing proof and approval support the featured flow', () => {
  const route = read('routes/bankTransfers.js');
  const service = read('services/bankTransferService.js');
  const migration = read('migrations/2070_featured_listing_entitlements.sql');

  assert.match(route, /'\/listing\/proof'/);
  assert.match(route, /submitListingProof/);
  assert.match(service, /submitListingProof/);
  assert.match(service, /payment_type === 'landlord_listing'/);
  assert.match(migration, /featured_until TIMESTAMPTZ/);
  assert.match(migration, /listing_plan_id VARCHAR\(50\)/);
  assert.match(migration, /landlord_listing/);
});
