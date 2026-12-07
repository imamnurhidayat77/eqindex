import EventViews from '../components/EventViews';
import UpcomingShows from '../components/UpcomingShows';
import EventsHome from '../components/EventsHome';
import { EQEVENTS, EQINDEX, currentProduct } from '../lib/products';

// Home (Imam 2026-12-07): shows riders can enter here, then past results.
// No rankings or standings on Home. Split deploy: EQEvents home is the
// show list (EventsHome), EQIndex home the results.
export default function Home() {
  const product = currentProduct();
  if (product === EQEVENTS) return <EventsHome />;
  return (
    <div className="flex flex-col gap-10">
      <h1 className="sr-only">{product === EQINDEX ? 'EQIndex: show jumping results' : 'EQIndex: shows to enter and results'}</h1>
      {product !== EQINDEX && <UpcomingShows />}
      <div><EventViews /></div>
    </div>
  );
}
