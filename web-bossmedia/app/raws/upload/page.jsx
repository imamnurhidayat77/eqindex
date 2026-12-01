import UploadQrClient from '../../../components/UploadQrClient';

export const metadata = {
  title: 'Share your Raws',
  description: 'Share your photos and videos from an event. Our team checks every upload before it goes live.',
  robots: { index: false },
};

export default async function RawsUploadPage(props) {
  const searchParams = await props.searchParams;
  return <UploadQrClient eventId={String(searchParams?.event || '')} />;
}
