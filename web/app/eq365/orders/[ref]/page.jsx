import { Suspense } from 'react';
import OrderPage from '../../../../components/eq365/OrderPage';

export const metadata = { title: 'Your order', robots: { index: false } };

export default async function Page({ params }) {
  const { ref } = await params;
  return <Suspense><OrderPage orderRef={ref} /></Suspense>;
}
