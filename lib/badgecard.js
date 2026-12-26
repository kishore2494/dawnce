// A badge picture to share ("look, I got gold"): 1080 x 1350 (Instagram and
// WhatsApp status size), in the brand guideline v4: a cream page, ink words, one
// shape (the ball: a big red dot with the badge name in it), the Locker Tamizh
// logo file, the Dawnce sun, the child's first name, the month and the trial-form link.
//
// shareBadge({ name, badgeKey, month, videos }) -> 'shared' | 'saved' | 'cancelled'
import { t } from './i18n.js?v=202612261754';
import { fmtMonth } from './util.js?v=202612261754';
import { CONFIG } from '../config.js?v=202612261754';
import { canShareImageNative, shareImageNative } from './push.js?v=202612261754';

const CREAM = '#FFEBCF', INK = '#151214', RED = '#E62B17';
const FONT = 'Anek, system-ui, sans-serif';
const SUN = 'M27 62Q28 37 50 36Q73 36 74 61M8 63Q50 57 93 62M50 6L50 22M19 18L29 31M82 17L71 31M4 41L17 46M97 40L84 46';

async function draw({ name, badgeKey, month, videos }) {
  const W = 1080, H = 1350;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const badge = t('badge.' + badgeKey);
  const title = t('share.badgeTitle', { name, badge });
  const sub = t('share.badgeSub', { month: fmtMonth(month), n: videos });
  const join = t('share.badgeJoin');
  // Wait for Anek (Latin and, when the words are Tamil, Tamil) before drawing any words.
  const all = title + sub + join + badge;
  await Promise.all([`800 120px Anek`, `700 40px Anek`, `500 34px Anek`].map(f => document.fonts.load(f, all))).catch(() => {});
  g.fillStyle = CREAM; g.fillRect(0, 0, W, H);
  // logo (the supplied file, ink letters and red dot for cream)
  try {
    const img = new Image(); img.src = new URL('../assets/logo-on-light.svg', import.meta.url).href;
    await img.decode();
    const lh = 170, lw = lh * (img.naturalWidth / img.naturalHeight || 1);
    g.drawImage(img, (W - lw) / 2, 80, lw, lh);
  } catch { /* no logo: the text below still says who */ }
  // the ball: one big red dot, the badge name in cream capitals inside it (bold and big, as cream on red must be)
  const cx = W / 2, cy = 600, r = 270;
  g.fillStyle = RED; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = CREAM;
  const fit = (text, px, weight, max, min = 40) => { let p = px; do { g.font = `${weight} ${p}px ${FONT}`; p -= 4; } while (g.measureText(text).width > max && p > min); };
  const big = badge.toLocaleUpperCase() + '.';
  fit(big, 150, 800, r * 1.6);
  g.fillText(big, cx, cy + 8);
  // words: ink on cream
  g.textBaseline = 'alphabetic'; g.fillStyle = INK;
  fit(title, 96, 800, W - 140);
  g.fillText(title, W / 2, 1000);
  fit(sub, 42, 600, W - 160, 34);
  g.fillText(sub, W / 2, 1070);
  // Dawnce sign and name at the foot
  const brand = `${CONFIG.programName} by ${CONFIG.brandName}`;
  g.font = `700 38px ${FONT}`;
  const bw = g.measureText(brand).width, sw = 76, gap = 18, x0 = (W - bw - sw - gap) / 2;
  g.save(); g.translate(x0, 1176); g.scale(sw / 100, sw / 100);
  g.strokeStyle = RED; g.lineWidth = 5.5; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(new Path2D(SUN)); g.restore();
  g.textAlign = 'left'; g.fillText(brand, x0 + sw + gap, 1222);
  g.textAlign = 'center'; g.font = `500 36px ${FONT}`;
  g.fillText(join, W / 2, 1282);
  return c;
}

export async function shareBadge(info) {
  const canvas = await draw(info);
  const link = new URL('../enroll/?src=badge', location.href).href;
  const text = t('share.badgeText', { name: info.name, badge: t('badge.' + info.badgeKey), program: CONFIG.programName, url: link });
  const file = `dawnce-${info.badgeKey}-${info.month}.png`;
  if (canShareImageNative()) {
    await shareImageNative(canvas.toDataURL('image/png').split(',')[1], file, text);
    return 'shared';
  }
  const blob = await new Promise(ok => canvas.toBlob(ok, 'image/png'));
  const f = new File([blob], file, { type: 'image/png' });
  if (navigator.canShare?.({ files: [f] })) {
    try { await navigator.share({ files: [f], text }); return 'shared'; } catch { return 'cancelled'; }
  }
  // A laptop: download the picture.
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return 'saved';
}
