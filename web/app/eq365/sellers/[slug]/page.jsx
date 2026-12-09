import SellerPage from '../../../../components/eq365/SellerPage';

export const metadata = { title: 'Seller' };

export default async function Seller({ params }) {
  const { slug } = await params;
  return <SellerPage slug={slug} />;
}
