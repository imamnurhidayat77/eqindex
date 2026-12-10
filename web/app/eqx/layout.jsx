import { EQX, currentProduct } from '../../lib/products';

export const metadata = {
  // On its own site the root layout already adds "· EQX".
  title: currentProduct() === EQX ? 'Horses for sale, lease and syndication' : 'EQX · Horses for sale, lease and syndication',
  description: 'Horses marked for sale, lease or syndication by their owners, each with its EQIndex competition record.',
};

export default function EqxLayout({ children }) {
  return children;
}
