// PIX6 share card (redesign 2026-12-17): a 1080x1350 image of the player's
// game day (total, place, points per class) for Instagram or WhatsApp.
// Uses the phone's share sheet when it can take files, else downloads the PNG.
import { fmtDay } from './dates';

const W = 1080;
const H = 1350;
const GOLD = '#FFD700';
const FONT = 'Manrope, Inter, system-ui, sans-serif';

function draw(summary) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#1d1b10');
  bg.addColorStop(0.6, '#0b0b0b');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W, 0, 0, W, 0, 900);
  glow.addColorStop(0, 'rgba(255,215,0,0.28)');
  glow.addColorStop(1, 'rgba(255,215,0,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);

  g.textBaseline = 'alphabetic';
  g.font = `700 64px ${FONT}`;
  g.fillStyle = '#fff';
  g.fillText('PIX', 90, 160);
  g.fillStyle = GOLD;
  g.fillText('6', 90 + g.measureText('PIX').width, 160);

  g.fillStyle = 'rgba(255,255,255,0.6)';
  g.font = `600 36px ${FONT}`;
  g.fillText(fmtDay(summary.date).toUpperCase(), 90, 300);
  g.fillStyle = '#fff';
  g.font = `700 64px ${FONT}`;
  g.fillText(summary.title.length > 26 ? `${summary.title.slice(0, 25)}…` : summary.title, 90, 380);

  g.fillStyle = GOLD;
  g.font = `800 260px ${FONT}`;
  g.fillText(String(summary.total), 80, 680);
  g.fillStyle = 'rgba(255,255,255,0.7)';
  g.font = `700 44px ${FONT}`;
  g.fillText('POINTS', 96, 750);
  if (summary.place) {
    g.fillStyle = '#fff';
    g.font = `700 56px ${FONT}`;
    g.fillText(`Place ${summary.place} of ${summary.players}`, 90, 850);
  }

  const cell = (W - 180 - 5 * 20) / 6;
  summary.classes.forEach((cl, i) => {
    const x = 90 + i * (cell + 20);
    g.fillStyle = cl.points ? 'rgba(255,215,0,0.16)' : 'rgba(255,255,255,0.06)';
    g.beginPath();
    g.roundRect(x, 950, cell, 180, 28);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.font = `700 32px ${FONT}`;
    g.textAlign = 'center';
    g.fillText(cl.label, x + cell / 2, 1010);
    g.fillStyle = cl.points ? GOLD : 'rgba(255,255,255,0.4)';
    g.font = `800 64px ${FONT}`;
    g.fillText(cl.points == null ? '–' : String(cl.points), x + cell / 2, 1095);
    g.textAlign = 'left';
  });

  g.fillStyle = 'rgba(255,255,255,0.5)';
  g.font = `600 34px ${FONT}`;
  g.fillText('Pick five horses. Free to play.', 90, 1250);
  return c;
}

export async function shareScore(summary) {
  const canvas = draw(summary);
  const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/png'));
  if (!blob) throw new Error('Could not make the image');
  const file = new File([blob], 'pix6-score.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'My PIX6 score' });
    } catch (e) {
      if (e.name !== 'AbortError') throw e;
    }
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
