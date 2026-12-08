// Browser tab title for this section. Client-component pages can't export
// metadata, so the title lives in this pass-through layout.
import { SITE_NAME } from '../../lib/products';
export const metadata = { title: { default: 'Create account', template: `%s · ${SITE_NAME}` } };

export default function Layout({ children }) {
  return children;
}
