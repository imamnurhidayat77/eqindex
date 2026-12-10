/** @type {import('next').NextConfig} */
const IS_EQEVENTS = String(process.env.NEXT_PUBLIC_PRODUCT || '').trim().toLowerCase() === 'eqevents';
const API_URL = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

module.exports = {
  // The project root AGENTS.md governs agents; keep `next dev` from writing
  // its own copy into this folder.
  agentRules: false,
  // Pick Six became Picks, then PIX6 (Charles 2026-12-10). /picks stays the path, old links keep working.
  async redirects() {
    return [
      { source: '/pick-six', destination: '/picks', permanent: true },
      { source: '/pick-six/:path*', destination: '/picks/:path*', permanent: true },
      // EQEvents' home (Shows) is the list of shows to enter, so the old
      // Enter list goes there (Charles 2026-12-10 "Is Show and Enter the same
      // thing??"). /enter/<show> pages stay. Not permanent, easy to undo.
      ...(IS_EQEVENTS ? [{ source: '/enter', destination: '/', permanent: false }] : []),
    ];
  },
  async rewrites() {
    return [
      // Same-origin API proxy: browser calls /api/* (first-party cookies,
      // immune to third-party cookie blocking), server forwards to Cloud Run.
      { source: '/api/:path*', destination: `${API_URL}/:path*` },
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
        ],
      },
    ];
  },
};
