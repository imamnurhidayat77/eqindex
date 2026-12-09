import MemberListingsReview from '../../../components/MemberListingsReview';

export const metadata = { title: 'EQX horses' };

export default function AdminEqx() {
  return (
    <MemberListingsReview market="x" title="EQX horses"
      intro="Horses members marked for sale, lease or syndication. Check the member has a right to list the horse, then approve it: it shows on EQX and gets the EQX tag next to its name. Listings by a horse's verified owner go live without review." />
  );
}
