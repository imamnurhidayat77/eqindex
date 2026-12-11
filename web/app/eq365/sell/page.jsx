import { Suspense } from 'react';
import SellPage from '../../../components/eq365/SellPage';

export const metadata = {
  title: 'Sell your tack',
  description: 'Post your second-hand saddles, bridles, rugs and boots on EQ365. Buyers message you directly.',
};

export default function Sell() {
  return <Suspense fallback={null}><SellPage /></Suspense>;
}
