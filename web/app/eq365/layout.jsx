import ShopBar from '../../components/eq365/ShopBar';
import { SITE_NAME } from '../../lib/products';

export const metadata = {
  title: { default: 'EQ365 · Gear, supplements and horses', template: `%s · EQ365${SITE_NAME === 'EQ365' ? '' : ` on ${SITE_NAME}`}` },
  description: 'EQMarket, EQSupplements and EQX: buy gear and supplements, and find horses for sale and lease in New Zealand.',
};

// Every /eq365 page shares the shop bar (marketplaces, search, cart).
export default function Eq365Layout({ children }) {
  return (
    <>
      <ShopBar />
      {children}
    </>
  );
}
