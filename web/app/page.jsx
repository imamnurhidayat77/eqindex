import EventViews from '../components/EventViews';
import UpcomingShows from '../components/UpcomingShows';
import EventsHome from '../components/EventsHome';
import ShopBar from '../components/eq365/ShopBar';
import ShopHome from '../components/eq365/ShopHome';
import { EQ365, EQEVENTS, EQINDEX, currentProduct } from '../lib/products';

// Home (Imam 2026-12-07): shows riders can enter here, then past results.
// No rankings or standings on Home. Split deploy: EQEvents home is the
// show list (EventsHome), EQIndex home the results.
export default function Home() {
  const product = currentProduct();
  if (product === EQEVENTS) return <EventsHome />;
  if (product === EQ365) return <><ShopBar /><ShopHome /></>;
  return (
    <div className="flex flex-col gap-10">
      <h1 className="sr-only">{product === EQINDEX ? 'EQIndex: show jumping results' : 'EQIndex: shows to enter and results'}</h1>
      {product !== EQINDEX && <UpcomingShows />}
      <div><EventViews /></div>
    </div>
  );
}
