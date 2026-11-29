// Model B round scores are stored (migration 125: modelb_round_mat) and
// marked dirty by DB triggers whenever results, classes, events, excluded
// class types or the scoring version change. Before Model B reads, ask the
// DB to rebuild them if needed. The check is one tiny query, sent at most
// every CHECK_MS per instance; concurrent requests share one call. Fail-open:
// before 125 is applied (function missing) or on any DB error the request
// goes ahead and simply reads the live view as before.
const CHECK_MS = 10 * 1000;

function createModelbFresh({ now = Date.now, log = console.error } = {}) {
  let checkedAt = 0;
  let inFlight = null;
  let warned = false;

  function ensure(pool) {
    if (inFlight) return inFlight;
    if (now() - checkedAt < CHECK_MS) return Promise.resolve();
    inFlight = pool.query('SELECT modelb_refresh_if_dirty() AS rebuilt')
      .then(() => { checkedAt = now(); })
      .catch((e) => {
        checkedAt = now();
        if (!warned) { warned = true; log('[modelb] freshness check skipped:', e.message); }
      })
      .finally(() => { inFlight = null; });
    return inFlight;
  }

  // Data just changed through the API: check on the next read, not in 10 s.
  function markStale() { checkedAt = 0; }

  return { ensure, markStale };
}

const shared = createModelbFresh();

module.exports = { createModelbFresh, CHECK_MS, ensureModelbFresh: shared.ensure, markModelbStale: shared.markStale };
