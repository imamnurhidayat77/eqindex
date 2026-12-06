import { redirect } from 'next/navigation';
import UploadQrClient from '../../../components/UploadQrClient';

export const metadata = {
  title: 'Share your Raws',
  description: 'Share your photos and videos from an event. Our team checks every upload before it goes live.',
  robots: { index: false },
};

export default async function RawsUploadPage(props) {
  const searchParams = await props.searchParams;
  const eventId = String(searchParams?.event || '');
  // No event picked: send people to the code entry page instead of an error.
  if (!eventId) redirect('/upload');
  return <UploadQrClient eventId={eventId} />;
}
