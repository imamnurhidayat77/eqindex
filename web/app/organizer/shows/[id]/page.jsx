'use client';
import ShowWorkspace from '../../../../components/organizer/ShowWorkspace';
import { LiveConsoleProvider, ORGANIZER_CONSOLE } from '../../../../lib/live-console';

export default function OrganizerShow() {
  return <LiveConsoleProvider value={ORGANIZER_CONSOLE}><ShowWorkspace /></LiveConsoleProvider>;
}
