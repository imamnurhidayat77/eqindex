'use client';
import PrintDocs from '../../../../../components/organizer/PrintDocs';
import { LiveConsoleProvider, ORGANIZER_CONSOLE } from '../../../../../lib/live-console';

export default function OrganizerPrint() {
  return <LiveConsoleProvider value={ORGANIZER_CONSOLE}><PrintDocs /></LiveConsoleProvider>;
}
