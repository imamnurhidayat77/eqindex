import Eq365Home from '../../components/Eq365Home';

export const metadata = { title: 'EQ365' };

// Until EQ365 has its own domain, every site serves its landing page here.
export default function Eq365Page() {
  return <Eq365Home />;
}
