'use client';
// Ask an expert (EQSupplements): a question to the EQ365 team, optionally
// about one supplement. Stored as an enquiry of kind "expert".
import ContactForm from './ContactForm';
import { shopPost } from './shopApi';

const HORSE = { key: 'horse', label: 'About your horse', optional: true, max: 300, placeholder: 'Age, breed, workload, anything relevant' };

export default function AskExpert({ product = null }) {
  return (
    <section aria-labelledby="ask-expert" className="rounded-2xl border border-line bg-card p-5 md:p-6">
      <h2 id="ask-expert" className="font-display text-[20px] font-semibold tracking-tight text-white">Ask an expert</h2>
      <p className="mb-4 mt-1 max-w-[60ch] text-[14px] text-muted">
        Not sure which supplement suits your horse? Tell us about them and we will reply by email.
      </p>
      <ContactForm extra={[HORSE]} messageLabel="Your question" submitLabel="Send question"
        placeholder={product ? `Ask about ${product.title}` : 'What would you like to know?'}
        send={(f) => shopPost('/enquiries', { ...f, kind: 'expert', product_id: product?.id })}
        sent={(f) => `We will reply to ${f.email}.`} />
    </section>
  );
}
