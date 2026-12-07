'use client';
import NewShow from '../../../components/organizer/NewShow';
import { LiveConsoleProvider, ORGANIZER_CONSOLE } from '../../../lib/live-console';

export default function OrganizerNewShow() {
  return <LiveConsoleProvider value={ORGANIZER_CONSOLE}><NewShow /></LiveConsoleProvider>;
}
