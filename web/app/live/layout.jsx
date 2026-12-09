// Browser tab title for the public live scoring pages (served on both sites).
import { SITE_NAME } from '../../lib/products';

export const metadata = { title: { default: 'Live results', template: `%s · ${SITE_NAME}` } };

export default function Layout({ children }) {
  return children;
}
