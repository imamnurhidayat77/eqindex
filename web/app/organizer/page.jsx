'use client';
import ShowsHome from '../../components/organizer/ShowsHome';
import { LiveConsoleProvider, ORGANIZER_CONSOLE } from '../../lib/live-console';

export default function OrganizerHome() {
  return <LiveConsoleProvider value={ORGANIZER_CONSOLE}><ShowsHome /></LiveConsoleProvider>;
}
