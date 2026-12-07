import { SITE_NAME } from '../../../lib/products';

// Browser tab title for this section. Client-component pages can't export
// metadata, so the title lives in this pass-through layout.
export const metadata = { title: { default: 'Audit log', template: `%s · Admin · ${SITE_NAME}` } };

export default function Layout({ children }) {
  return children;
}
