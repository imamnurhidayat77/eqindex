'use client';
import LiveClasses from '../../../components/live/LiveClasses';
import { LiveConsoleProvider, ORGANIZER_CONSOLE } from '../../../lib/live-console';

export default function OrganizerLive() {
  return <LiveConsoleProvider value={ORGANIZER_CONSOLE}><LiveClasses /></LiveConsoleProvider>;
}
