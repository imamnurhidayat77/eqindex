// Browser tab title for this section. Client-component pages can't export
// metadata, so the title lives in this pass-through layout.
export const metadata = { title: { default: 'Organisers', template: '%s · Admin · EQEvents' } };

export default function Layout({ children }) {
  return children;
}
