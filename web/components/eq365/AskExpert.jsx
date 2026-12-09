'use client';
// Ask an expert (EQSupplements): a question to the EQ365 team, optionally
// about one supplement. Stored as an enquiry of kind "expert".
import ContactForm from './ContactForm';
import { shopPost } from './shopApi';
import css from './shop.module.css';

const HORSE = { key: 'horse', label: 'About your horse', optional: true, max: 300, placeholder: 'Age, breed, workload, anything relevant' };

export default function AskExpert({ product = null }) {
  return (
    <section aria-labelledby="ask-expert" className={`${css.panel} grid gap-8 md:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]`}>
      <div className="grid content-start gap-2">
        <p className={css.eyebrow}>Supplement help</p>
        <h2 id="ask-expert" className={css.h2}>Ask an expert</h2>
        <p className={css.sub}>Not sure which supplement suits your horse? Tell us about them and we will reply by email.</p>
      </div>
      <ContactForm extra={[HORSE]} messageLabel="Your question" submitLabel="Send question"
        placeholder={product ? `Ask about ${product.title}` : 'What would you like to know?'}
        send={(f) => shopPost('/enquiries', { ...f, kind: 'expert', product_id: product?.id })}
        sent={(f) => `We will reply to ${f.email}.`} />
    </section>
  );
}
