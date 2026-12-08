import { Suspense } from 'react';
import CheckIn from '../../../components/organizer/CheckIn';

export const metadata = { title: 'Check in' };

export default function OrganizerCheckIn() {
  return <Suspense fallback={null}><CheckIn /></Suspense>;
}
