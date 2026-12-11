import MarketNav from '../../components/market/MarketNav';

export const metadata = {
  title: { default: 'EQMarket · Sponsor deals for riders', template: '%s · EQMarket' },
  description: 'The businesses that sponsor New Zealand shows, their deals for riders, and the Sponsor Exchange where brands and riders find each other.',
};

export default function MarketLayout({ children }) {
  return (
    <>
      <MarketNav />
      {children}
    </>
  );
}
