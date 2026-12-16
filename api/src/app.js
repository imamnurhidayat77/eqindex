const express = require('express');
const { applySecurity } = require('./middleware/security');
const { mountSession } = require('./middleware/session');
const { mountCache } = require('./middleware/cache');
const { mountPrivacyMask } = require('./middleware/privacy-mask');
const mountPublicRoutes = require('./routes/public');
const mountUserRoutes = require('./routes/user');
const mountAuthRoutes = require('./routes/auth');
const mountAdminRoutes = require('./routes/admin');
const mountResultDraftRoutes = require('./routes/resultDrafts');
const mountSeasonRoutes = require('./routes/season');
const mountEventResultRoutes = require('./routes/eventResults');
const mountSponsorBillingRoutes = require('./routes/sponsorBilling');
const mountScoringRoutes = require('./routes/scoring');
const mountCategoryRoutes = require('./routes/categories');
const mountBreederRoutes = require('./routes/breeders');
const mountTalentSquadRoutes = require('./routes/talentSquads');
const mountSireRoutes = require('./routes/sires');
const mountMediaRoutes = require('./routes/media');
const mountSocialRoutes = require('./routes/social');
const mountInboundRoutes = require('./routes/inbound');
const mountMerchRoutes = require('./routes/merch');
const mountLiveScoringRoutes = require('./routes/liveScoring');
const mountEntryRoutes = require('./routes/entries');
const mountOrganiserShowRoutes = require('./routes/organiserShows');
const mountShowSponsorRoutes = require('./routes/showSponsors');
const mountShowDocumentRoutes = require('./routes/showDocuments');
const mountShowHelpRoutes = require('./routes/showHelp');
const mountEq365Routes = require('./routes/eq365');
const mountSponsorExchangeRoutes = require('./routes/sponsorExchange');
const mountPickSixRoutes = require('./routes/pickSix');
const mountPushRoutes = require('./routes/push');
const mountGarageRoutes = require('./routes/garage');
const mountBrandRoutes = require('./routes/brands');

// Mount order mirrors the original index.js registration order.
// No two route files share a path prefix, so relative order across files
// cannot shadow: /events/compare-style static-vs-param pairs live in the
// same file in their original order.
function createApp() {
  const app = express();
  // Behind Cloud Run/Vercel the direct peer is always a proxy: without this,
  // req.ip is the proxy's (rate-limit misfires) and req.secure lies (the
  // Secure cookie flag can silently drop, logging everyone out).
  app.set('trust proxy', 1);
  // Stripe webhook needs the raw body — security middleware skips the
  // JSON parser for /api/stripe/webhook (raw parsed in the route itself).
  if (!process.env.STRIPE_SECRET_KEY) console.error('[boot] STRIPE_SECRET_KEY unset — checkout disabled');
  if (!process.env.STRIPE_WEBHOOK_SECRET) console.error('[boot] STRIPE_WEBHOOK_SECRET unset — webhook will 500');
  applySecurity(app);
  mountSession(app);
  // PIX6 "locks soon" push check rides on any request (at most once a minute).
  app.use(require('./routes/pickSix').pix6Reminders());
  mountCache(app);
  mountPrivacyMask(app);
  mountPublicRoutes(app);
  mountUserRoutes(app);
  mountAuthRoutes(app);
  mountAdminRoutes(app);
  mountResultDraftRoutes(app);
  mountSeasonRoutes(app);
  mountEventResultRoutes(app);
  mountSponsorBillingRoutes(app);
  mountScoringRoutes(app);
  mountCategoryRoutes(app);
  mountBreederRoutes(app);
  mountTalentSquadRoutes(app);
  mountSireRoutes(app);
  mountMediaRoutes(app);
  mountSocialRoutes(app);
  mountInboundRoutes(app);
  mountMerchRoutes(app);
  app.use(require('./lib/demoClock').demoClock(require('./db')));
  mountLiveScoringRoutes(app);
  mountEntryRoutes(app);
  mountOrganiserShowRoutes(app);
  mountShowSponsorRoutes(app);
  mountShowDocumentRoutes(app);
  mountShowHelpRoutes(app);
  mountEq365Routes(app);
  mountSponsorExchangeRoutes(app);
  mountPickSixRoutes(app);
  mountPushRoutes(app);
  mountGarageRoutes(app);
  mountBrandRoutes(app);
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error('[api]', err.message);
    // Deliberate client errors carry .status (message is safe by convention);
    // everything else stays a generic 500 so internals never leak.
    if (err.status) return res.status(err.status).json({ error: err.message });
    // A database rule refused a value (bad data, not a server fault): say
    // which rule, so the admin can fix the row instead of seeing "internal error".
    // A read with a malformed id (e.g. /photos/abc) just finds nothing.
    if (err.code === '22P02' && req.method === 'GET') return res.status(404).json({ error: 'not found' });
    const DB_RULES = { 23514: 'a value is out of range', 23505: 'it would duplicate an existing record', 23502: 'a required value is missing', 22001: 'a value is too long', 22003: 'a number is too large', '22P02': 'a value has the wrong format' };
    if (DB_RULES[err.code]) {
      const rule = err.constraint ? ` (${err.constraint})` : '';
      return res.status(400).json({ error: `Not saved: ${DB_RULES[err.code]}${rule}. Nothing was changed. Fix the row and try again.` });
    }
    res.status(500).json({ error: 'internal error' });
  });
  return app;
}

module.exports = { createApp };
