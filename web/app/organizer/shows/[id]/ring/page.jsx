'use client';
import RingMode from '../../../../../components/organizer/RingMode';
import { LiveConsoleProvider, ORGANIZER_CONSOLE } from '../../../../../lib/live-console';

export default function OrganizerRing() {
  return <LiveConsoleProvider value={ORGANIZER_CONSOLE}><RingMode /></LiveConsoleProvider>;
}
