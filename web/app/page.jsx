import EventViews from '../components/EventViews';
import UpcomingShows from '../components/UpcomingShows';

// Home (Imam 2026-12-07): shows riders can enter here, then past results.
// No rankings or standings on Home.
export default function Home() {
  return (
    <div className="flex flex-col gap-10">
      <h1 className="sr-only">EQIndex: shows to enter and results</h1>
      <UpcomingShows />
      <div><EventViews /></div>
    </div>
  );
}
