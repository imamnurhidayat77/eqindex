import MemberListingsReview from '../../../../components/MemberListingsReview';

export const metadata = { title: 'Rider listings' };

export default function AdminEq365Listings() {
  return (
    <MemberListingsReview market="market" title="Rider listings"
      intro="Second-hand tack riders posted on EQ365. Approve it to put it live (the rider gets an email), or turn it down. Buyers message the seller directly, EQ365 takes no payment." />
  );
}
