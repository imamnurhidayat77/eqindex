import { Suspense } from 'react';
import MyListingsPage from '../../../components/eq365/MyListingsPage';

export const metadata = { title: 'My listings', robots: { index: false } };

export default function Mine() {
  return <Suspense fallback={null}><MyListingsPage /></Suspense>;
}
