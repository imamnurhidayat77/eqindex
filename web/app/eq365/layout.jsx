import { SITE_NAME } from '../../lib/products';

// The shop's tabs, search and cart sit in the site header (components/Navbar.jsx);
// its footer replaces the site footer (FooterSwitch in app/layout.jsx).
export const metadata = {
  title: { default: 'EQ365 · Second-hand tack', template: `%s · EQ365${SITE_NAME === 'EQ365' ? '' : ` on ${SITE_NAME}`}` },
  description: 'Second-hand saddles, bridles, rugs and boots from New Zealand riders. Buyers message the seller directly.',
};

export default function Eq365Layout({ children }) {
  return children;
}
