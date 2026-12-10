// Browser tab title for the PIX6 game pages.
import { PIX6, SITE_NAME, currentProduct } from '../../lib/products';

// On its own site the root layout already says PIX6.
const onPix = currentProduct() === PIX6;
export const metadata = { title: { default: onPix ? 'Game days' : 'PIX6', template: onPix ? '%s · PIX6' : `%s · PIX6 on ${SITE_NAME}` } };

export default function Layout({ children }) {
  return children;
}
