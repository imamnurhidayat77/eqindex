import { redirect } from 'next/navigation';

// Old admin class console links: the class console now lives in the organiser console.
export default async function Page({ params }) {
  const { id } = await params;
  redirect(`/organizer/live/${id}`);
}
