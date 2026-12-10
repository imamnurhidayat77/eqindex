import EventViews from '../components/EventViews';
import UpcomingShows from '../components/UpcomingShows';
import EventsHome from '../components/EventsHome';
import ShopHome from '../components/eq365/ShopHome';
import EqxHome from './eqx/page';
import PixHome from './picks/page';
import { EQ365, EQEVENTS, EQINDEX, EQX, PIX6, currentProduct } from '../lib/products';

// Home (Imam 2026-12-07): shows riders can enter, then past results.
// No rankings or standings on Home. Split deploy: EQEvents home is the
// show list (EventsHome), EQIndex home only the results (Imam 2026-12-10:
// the Enter button lives on the events list and show page instead).
export default function Home() {
  const product = currentProduct();
  if (product === EQEVENTS) return <EventsHome />;
  if (product === EQ365) return <ShopHome />;
  // The EQX site opens on its horse list (Charles 2026-12-10).
  if (product === EQX) return <EqxHome />;
  // The PIX6 site opens on its game days.
  if (product === PIX6) return <PixHome />;
  return (
    <div className="flex flex-col gap-10">
      <h1 className="sr-only">{product === EQINDEX ? 'EQIndex: show jumping results' : 'EQIndex: shows to enter and results'}</h1>
      {product !== EQINDEX && <UpcomingShows />}
      <div><EventViews /></div>
    </div>
  );
}
