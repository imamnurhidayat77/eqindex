// A few surface/text colours read a CSS variable first, so one subtree can
// re-theme them (the admin console sets these in app/admin/admin.module.css).
// The fallback is the site colour, so pages that set nothing are unchanged.
const themeable = (name, hex) => {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');
  return `rgb(var(--c-${name}, ${rgb}) / <alpha-value>)`;
};

/** @type {import('tailwindcss').Config} */
module.exports = {
  // hover: styles only on devices with a real pointer, so a tap on a phone
  // doesn't leave a button stuck in its hover state.
  future: { hoverOnlyWhenSupported: true },
  content: ['./app/**/*.{js,jsx}', './components/**/*.{js,jsx}', './lib/**/*.{js,jsx}'],
  theme: {
    extend: {
      // Palette per EQIndex Designer Briefing §3 (BossMedia dark identity).
      // Names are stable API — pages reference names, never hex.
      colors: {
        ink: themeable('ink', '#0A0A0A'),
        navbg: themeable('navbg', '#0A0A0A'),
        card: themeable('card', '#141414'),
        card2: themeable('card2', '#1E1E1E'),
        line: themeable('line', '#2A2A2A'),
        rowline: themeable('rowline', '#242424'),
        body: themeable('body', '#FFFFFF'),
        muted: themeable('muted', '#A0A0A0'),
        // #666 failed WCAG AA on ink/card (3.6:1). #8A8A8A = 5.3:1 on card.
        faint: themeable('faint', '#8A8A8A'),
        gold: themeable('gold', '#FFD700'),
        golddim: '#E6C200',
        goldbg: themeable('goldbg', '#2A2500'),
        moss: themeable('moss', '#00C853'),
        mint: '#00C853',
        greenbg: themeable('greenbg', '#0B2E16'),
        blood: themeable('blood', '#FF1744'),
        danger: '#FF1744',
        redbg: themeable('redbg', '#30070F'),
        ember: themeable('ember', '#FF6B00'),
        emberbg: themeable('emberbg', '#2E1500'),
        sky: themeable('sky', '#4C9AFF'),
        info: '#4C9AFF',
        bluebg: themeable('bluebg', '#10233D'),
        viol: '#8E7CFF',
        violet: '#8E7CFF',
        barbg: '#2A2A2A',
        // Switch track (on) and knob (on); the admin theme flips them to shadcn's
        // white track + dark knob.
        toggle: themeable('toggle', '#00C853'),
        toggleknob: themeable('toggleknob', '#FFFFFF'),
      },
      // 1440px of content (the admin console's width) plus 32px gutters.
      maxWidth: { shell: '1504px' },
      fontFamily: {
        display: ['Oswald', 'Inter', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
