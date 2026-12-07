'use client';
import SpeakerView from '../../../../../components/live/SpeakerView';
import { LiveConsoleProvider, ORGANIZER_CONSOLE } from '../../../../../lib/live-console';

export default function OrganizerSpeaker() {
  return <LiveConsoleProvider value={ORGANIZER_CONSOLE}><SpeakerView /></LiveConsoleProvider>;
}
