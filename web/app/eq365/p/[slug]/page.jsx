import ProductPage from '../../../../components/eq365/ProductPage';
import { API } from '../../../../lib/api';

export async function generateMetadata({ params }) {
  const { slug } = await params;
  try {
    const r = await fetch(`${API}/api/eq365/products/${encodeURIComponent(slug)}`, { next: { revalidate: 60 } });
    const p = r.ok ? (await r.json()).data : null;
    return p ? { title: p.title, description: p.summary || undefined } : { title: 'Not listed' };
  } catch { return { title: 'EQ365' }; }
}

export default async function Page({ params }) {
  const { slug } = await params;
  return <ProductPage slug={slug} />;
}
