import { CARD, H1, H2, MUT, SUB } from '../../lib/tokens';
import { SITE_NAME } from '../../lib/products';
export default function Privacy() {
  return (
    <>
      <h1 className={H1}>Privacy</h1>
      <p className={SUB}>How {SITE_NAME} handles data.</p>
      <section className={CARD}>
        <p>Competition results shown on {SITE_NAME} are sporting records already made
        public by event organisers. Personal data is limited to names and
        regions as they appear in published results.</p>
        <p className={MUT}>Private stable records (training, health) are visible
        only in this demo context. Corrections or removal requests: contact us
        via the Contact page.</p>
      </section>
      <section className={CARD}>
        <h2 className={`${H2} mb-2`}>Name opt-out (privacy blur)</h2>
        <p>Riders (or parents/guardians of young riders) can ask for a name to be
        withheld from public display — for example junior and pony riders. An
        opted-out rider or horse appears under a stable pseudonym
        (e.g. “Rider 3F9A”) with a Private badge.</p>
        <p className={MUT}>The underlying results still count toward rankings,
        partnerships and trends — only the displayed name (plus profile photo
        and bio, where present) is hidden. Verified riders can toggle this
        themselves from their profile page; otherwise contact us via the
        Contact page and an administrator will apply it.</p>
      </section>
      <section className={CARD}>
        <h2 className={`${H2} mb-2`}>Event photos & reels</h2>
        <p>Photos and reels from events are taken by our photographer and sold here.
        They stay visible in galleries while published. Two rights apply to everyone,
        especially parents/guardians of young riders:</p>
        <p><b>Photo opt-out.</b> Ask us (or toggle via an administrator) to hide a
        rider&apos;s or horse&apos;s photos from all public galleries. Hidden photos stay
        purchasable via direct link and stay visible in the owner&apos;s own watchlist
        and library — they simply stop appearing while browsing.</p>
        <p><b>Takedown.</b> Anyone logged in can request takedown from the photo&apos;s
        own page (&ldquo;Request takedown&rdquo;). We review within <b>48 hours</b>;
        valid requests are archived (buyers keep files they already paid for).</p>
        <p className={MUT}>Retention: unpublished drafts are deleted after 90 days.
        Order reference selfies (reels) are deleted 30 days after delivery.
        Withdrawing consent always works — including for previously published photos.</p>
      </section>
    </>
  );
}
