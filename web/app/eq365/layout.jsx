import ShopFooter from '../../components/eq365/ShopFooter';
import { SITE_NAME } from '../../lib/products';

// The shop's tabs, search and cart sit in the site header (components/Navbar.jsx).
export const metadata = {
  title: { default: 'EQ365 · Gear, supplements and horses', template: `%s · EQ365${SITE_NAME === 'EQ365' ? '' : ` on ${SITE_NAME}`}` },
  description: 'EQMarket, EQSupplements and EQX: buy gear and supplements, and find horses for sale and lease in New Zealand.',
};

export default function Eq365Layout({ children }) {
  return <>{children}<ShopFooter /></>;
}
