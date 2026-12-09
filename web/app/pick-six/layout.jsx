// Browser tab title for the Pick Six game pages (EQEvents).
import { SITE_NAME } from '../../lib/products';

export const metadata = { title: { default: 'Pick Six', template: `%s · ${SITE_NAME}` } };

export default function Layout({ children }) {
  return children;
}
