import { redirect } from 'next/navigation';

// The organiser console starts at the show list (one workspace per show).
export default function OrganizerLiveIndex() {
  redirect('/organizer');
}
