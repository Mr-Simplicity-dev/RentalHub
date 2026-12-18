const express = require('express');
const {
  createStore
} = require('../services/seo/core');
const db = createStore(require('../config/middleware/database'));
const {
  ACTIVE_PROPERTY_FILTER
} = require('../config/utils/seoPageService');
const {
  isSearchCrawler,
  renderPageHtml,
  escapeHtml
} = require('../config/utils/seoHtmlRenderer');
const {
  safeJson
} = require('../config/utils/seoPolicy');
const {
  getFrontendUrl
} = require('../config/utils/frontendUrl');
const router = express.Router();
const renderPropertyPreview = async (req, res, next) => {
  const shareView = req.query.share === 'video' || req.path.endsWith('/share');
  if (shareView) res.set('Cache-Control','no-store');
  if (!shareView && !isSearchCrawler(req.get('user-agent'))) return next();
  res.vary('User-Agent');
  try {
    const property = (await db.query(`SELECT p.id,p.title,p.city,p.area,p.rent_amount,p.payment_frequency,p.updated_at,s.state_name,(SELECT pp.photo_url FROM property_photos pp WHERE pp.property_id=p.id ORDER BY pp.is_primary DESC,pp.upload_order,pp.id LIMIT 1) AS share_photo FROM properties p JOIN states s ON s.id=p.state_id WHERE p.id=$1 AND p.deleted_at IS NULL AND ${ACTIVE_PROPERTY_FILTER}`, [req.params.id])).rows[0];
    if (!property) {
      res.set('X-Robots-Tag', 'noindex, follow');
      return res.status(404).type('html').send('<!doctype html><html lang="en"><head><meta name="robots" content="noindex,follow"><title>Property unavailable</title></head><body><h1>This property is not currently available</h1><a href="/properties">Browse current listings</a></body></html>');
    }
    const canonical = getFrontendUrl() + '/properties/' + property.id,
      title = (shareView?'Verified rental home in '+property.state_name:property.title) + ' | Amana RentalHub NG',
      description = `View this current verified rental listing in ${(shareView?property.state_name:property.city || property.state_name)}. Check the listing for full features, rent terms and availability.`;
    const rent = property.rent_amount!=null && Number.isFinite(Number(property.rent_amount)) && Number(property.rent_amount)>0 ? '₦'+Number(property.rent_amount).toLocaleString('en-NG') : 'Not specified';
    let body = '<h1>' + escapeHtml(shareView?'Verified rental home':property.title) + '</h1><p>' + escapeHtml(shareView?property.state_name:property.city || property.state_name) + '</p><p>' + escapeHtml(description) + '</p><p>Asking rent: ' + escapeHtml(rent) + ' / ' + escapeHtml(property.payment_frequency || 'specified period') + '</p><p><a href="' + escapeHtml(canonical) + '">Open this property</a> · <a href="/properties">Browse rental homes</a></p>';
    const marketing=shareView?await require('../config/utils/propertyMarketingVideo').getPublicMarketing(property.id).catch(()=>null):null;
    let image=null;try { const u=new URL(property.share_photo);if(u.protocol==='https:'&&u.hostname==='res.cloudinary.com')image=u.href; } catch {}
    if(shareView) {
      const video='/api/properties/'+property.id+'/marketing-video';
      const media=marketing?'<video controls playsinline preload="none" width="100%" poster="'+escapeHtml(image||getFrontendUrl()+'/og-preview.svg')+'" src="'+video+'"></video><p><a href="'+video+'?download=1">Download marketing video</a></p>':(image?'<img width="100%" alt="Property preview" src="'+escapeHtml(image)+'">':'');
      body='<h1>Amana RentalHub NG</h1>'+media+body+'<p><a href="'+escapeHtml(canonical)+'">View listing and apply through Amana RentalHub</a></p>';
      res.set('Cache-Control','no-store');
    }
    const jsonLd = safeJson({
      '@context': 'https://schema.org',
      '@type': 'RealEstateListing',
      name: shareView?'Verified rental home':property.title,
      url: canonical,
      description
    });
    const html = renderPageHtml({
      title,
      description,
      canonical,
      body,
      jsonLd,
      ogImage:image,
      indexable:!shareView,
      ogUrl:shareView?canonical+'?share=video':canonical
    }).replace(/<script\s/g, `<script nonce="${res.locals?.cspNonce || ''}" `);
    res.type('html').send(html);
  } catch (e) {
    req.logger?.error('Public property metadata unavailable', {
      code: e.code
    });
    res.set('X-Robots-Tag', 'noindex');
    res.status(503).send('Property data is temporarily unavailable.');
  }
};
router.get('/properties/:id(\\d+)',renderPropertyPreview);
module.exports = router;
module.exports.renderPropertyPreview=renderPropertyPreview;
