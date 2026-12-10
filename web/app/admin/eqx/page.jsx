import MemberListingsReview from '../../../components/MemberListingsReview';

export const metadata = { title: 'EQX horses' };

export default function AdminEqx() {
  return (
    <MemberListingsReview market="x" title="EQX horses"
      intro="Horses members listed for sale, lease or syndication. Check the member has a right to list the horse, then approve it. Horses not on EQIndex always wait here; a listing sent with a claim is approved together with the claim. Listings by a horse's verified owner go live without review." />
  );
}
