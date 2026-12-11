'use client';
// Proof of ownership in a horse claim (Imam 2026-12-11): the ESNZ
// registration number, or "Not registered with ESNZ" plus a short note.
// Our team checks every claim by hand; the API applies the same rule.
import { AREA, FIELD, FormField } from '../AdminForm';

// value: { esnz_number, esnz_unregistered, note }; onChange(next value).
export default function ClaimProof({ value, onChange }) {
  const set = (k, v) => onChange({ ...value, [k]: v });
  const unregistered = !!value.esnz_unregistered;
  return (
    <>
      <FormField label="ESNZ registration number" required={!unregistered}
        hint={unregistered ? 'Not needed: tell us why in the note.' : 'We match it against the ESNZ register.'}>
        <input className={FIELD} maxLength={40} value={unregistered ? '' : value.esnz_number} disabled={unregistered}
          onChange={(e) => set('esnz_number', e.target.value)} placeholder="e.g. 12345" autoComplete="off" />
      </FormField>
      <label className="flex min-h-9 cursor-pointer items-start gap-2.5 self-end rounded-md border border-line px-3 py-2 text-[14px] text-body transition-[border-color] duration-150 hover:border-faint/60 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-white/15">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-white" checked={unregistered}
          onChange={(e) => set('esnz_unregistered', e.target.checked)} />
        <span>Not registered with ESNZ<span className="block text-[12px] text-muted">Imported, retired or never competed. We check it by hand.</span></span>
      </label>
      <FormField label="Note for our team" required={unregistered} optional={!unregistered} wide className="sm:col-span-2">
        <textarea className={AREA} rows={2} maxLength={500} value={value.note} onChange={(e) => set('note', e.target.value)}
          placeholder={unregistered ? 'Why the horse is not registered, and how you are linked to it' : 'How long you have owned the horse, who rides it, anything that helps us check'} />
      </FormField>
    </>
  );
}
