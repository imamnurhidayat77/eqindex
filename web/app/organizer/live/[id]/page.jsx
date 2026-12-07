'use client';
import LiveClassConsole from '../../../../components/live/LiveClassConsole';
import { LiveConsoleProvider, ORGANIZER_CONSOLE } from '../../../../lib/live-console';

export default function OrganizerLiveClass() {
  return <LiveConsoleProvider value={ORGANIZER_CONSOLE}><LiveClassConsole /></LiveConsoleProvider>;
}
