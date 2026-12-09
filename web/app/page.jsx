import EventViews from '../components/EventViews';
import UpcomingShows from '../components/UpcomingShows';
import EventsHome from '../components/EventsHome';
import ShopHome from '../components/eq365/ShopHome';
import { EQ365, EQEVENTS, currentProduct } from '../lib/products';

// Home (Imam 2026-12-07): shows riders can enter, then past results.
// No rankings or standings on Home. Split deploy: EQEvents home is the
// show list (EventsHome), EQIndex home the results with the shows taking
// entries on EQEvents on top (Charles 2026-12-09).
export default function Home() {
  const product = currentProduct();
  if (product === EQEVENTS) return <EventsHome />;
  if (product === EQ365) return <ShopHome />;
  return (
    <div className="flex flex-col gap-10">
      <h1 className="sr-only">EQIndex: shows to enter and results</h1>
      <UpcomingShows />
      <div><EventViews /></div>
    </div>
  );
}
