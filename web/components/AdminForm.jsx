// Shared form building blocks for the admin console (shadcn-style).
// One control height (36px), one border, one focus ring, so every form in
// /admin lines up: text inputs, Dropdown variant="input", dates and files.

// Text, number and date inputs.
export const FIELD = 'h-9 min-w-0 rounded-md border border-line bg-ink px-3 text-sm text-body placeholder:text-faint '
  + 'transition-[border-color,box-shadow] duration-150 ease-out hover:border-faint/40 '
  + 'focus-visible:outline-none focus-visible:border-muted focus-visible:ring-[3px] focus-visible:ring-white/10 '
  + 'disabled:cursor-not-allowed disabled:opacity-50';

// Multi-line text: same look, natural height.
export const AREA = FIELD.replace('h-9 ', '') + ' py-2 leading-relaxed';

// Native file input with a real-looking button instead of the browser grey one.
export const FILE = 'block w-full text-sm text-muted cursor-pointer '
  + 'file:mr-3 file:h-9 file:cursor-pointer file:rounded-md file:border file:border-line file:bg-card2 file:px-3 '
  + 'file:text-sm file:font-medium file:text-body hover:file:bg-line';

// Label on top, optional hint (or error) under the control.
export function FormField({ label, hint, error, required = false, optional = false, wide = false, className = '', children }) {
  return (
    <label className={`flex min-w-0 flex-col gap-2 ${wide ? 'md:col-span-2' : ''} ${className}`}>
      <span className="text-[13px] font-medium leading-none text-body">
        {label}
        {required && <span className="ml-0.5 text-muted" aria-hidden="true">*</span>}
        {optional && <span className="ml-1.5 font-normal text-faint">optional</span>}
      </span>
      {children}
      {error
        ? <span className="text-[12px] leading-snug text-blood">{error}</span>
        : hint && <span className="text-[12px] leading-snug text-faint">{hint}</span>}
    </label>
  );
}

// A titled group inside a form card. Sections stack with a divider between.
export function FormSection({ title, description, children, cols = 2 }) {
  const grid = cols === 3 ? 'md:grid-cols-3' : cols === 1 ? '' : 'md:grid-cols-2';
  return (
    <fieldset className="min-w-0 border-t border-line px-5 py-5 first:border-t-0 md:px-6">
      {title && <legend className="sr-only">{title}</legend>}
      {(title || description) && (
        <div className="mb-4" aria-hidden="true">
          {title && <p className="text-sm font-semibold text-white">{title}</p>}
          {description && <p className="mt-1 text-[13px] leading-relaxed text-muted">{description}</p>}
        </div>
      )}
      <div className={`grid gap-4 ${grid}`}>{children}</div>
    </fieldset>
  );
}

// Card that holds a form: optional header, sections, and an action footer.
export function FormCard({ title, description, children, footer, className = '' }) {
  return (
    <section className={`mb-6 overflow-hidden rounded-xl border border-line bg-card ${className}`}>
      {(title || description) && (
        <header className="border-b border-line px-5 py-4 md:px-6">
          {title && <h2 className="text-[15px] font-semibold text-white">{title}</h2>}
          {description && <p className="mt-1 text-[13px] leading-relaxed text-muted">{description}</p>}
        </header>
      )}
      {children}
      {footer && (
        <footer className="flex flex-col-reverse gap-2 border-t border-line bg-white/[0.015] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end md:px-6">
          {footer}
        </footer>
      )}
    </section>
  );
}

// Inline status line for a form (error or success), with an icon so it is
// not colour alone.
export function FormNotice({ tone = 'error', children }) {
  if (!children) return null;
  const s = tone === 'error'
    ? 'border-blood/40 bg-redbg text-blood'
    : 'border-moss/40 bg-greenbg text-moss';
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`mb-4 flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm ${s}`}>
      <svg viewBox="0 0 16 16" className="mt-0.5 h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
        {tone === 'error'
          ? <><circle cx="8" cy="8" r="6.25" /><path d="M8 5v3.5M8 11h.01" /></>
          : <><circle cx="8" cy="8" r="6.25" /><path d="M5.5 8.2l1.7 1.7 3.3-3.6" /></>}
      </svg>
      <div className="min-w-0 text-body">{children}</div>
    </div>
  );
}

// Checkbox with a label and optional hint, aligned like shadcn's.
export function CheckField({ label, hint, checked, onChange, disabled = false }) {
  return (
    <label className={`flex items-start gap-3 ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}>
      <input type="checkbox" checked={checked} onChange={onChange} disabled={disabled}
        className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-line" />
      <span className="min-w-0">
        <span className="block text-[13px] font-medium leading-tight text-body">{label}</span>
        {hint && <span className="mt-1 block text-[12px] leading-snug text-faint">{hint}</span>}
      </span>
    </label>
  );
}

// Label text for a hand-built <label> (when FormField does not fit).
export const LABEL = 'text-[13px] font-medium leading-none text-body';
