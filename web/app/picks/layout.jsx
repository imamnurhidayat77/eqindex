// Browser tab title for the Picks game pages (EQEvents).
import { SITE_NAME } from '../../lib/products';

export const metadata = { title: { default: 'Picks', template: `%s · ${SITE_NAME}` } };

export default function Layout({ children }) {
  return children;
}
