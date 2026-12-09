import ShopHome from '../../components/eq365/ShopHome';

export const metadata = { title: { absolute: 'EQ365 · Second-hand tack from New Zealand riders' } };

// Until EQ365 has its own domain every site serves the shop here. On the
// EQ365 site itself the home page (app/page.jsx) shows the same thing.
export default function Eq365Page() {
  return <ShopHome />;
}
