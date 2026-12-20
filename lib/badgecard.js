// A badge picture to share ("look, I got gold"): 1080 x 1350 (Instagram and
// WhatsApp status size), black and white with the medal's colour, the child's
// first name, the month and the trial-form link.
//
// shareBadge({ name, badgeKey, month, videos }) -> 'shared' | 'saved' | 'cancelled'
import { t } from './i18n.js?v=202612201703';
import { fmtMonth } from './util.js?v=202612201703';
import { CONFIG } from '../config.js?v=202612201703';
import { canShareImageNative, shareImageNative } from './push.js?v=202612201703';

const COLOR = { silver: '#c4c4c4', gold: '#f1c75b', platinum: '#d9e4ee' };

async function draw({ name, badgeKey, month, videos }) {
  const W = 1080, H = 1350;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  await Promise.all([document.fonts.load('120px Instrument'), document.fonts.load('600 40px Archivo')]).catch(() => {});
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  // soft ring of light behind the medal
  const glow = g.createRadialGradient(W / 2, 560, 40, W / 2, 560, 520);
  glow.addColorStop(0, 'rgba(255,255,255,0.10)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow; g.fillRect(0, 0, W, H);
  // medal: same drawing as the app's (48-unit box)
  const col = COLOR[badgeKey] || '#fff', S = 10, x0 = W / 2 - 24 * S, y0 = 560 - 24 * S;
  g.lineWidth = 3 * S; g.strokeStyle = col;
  g.beginPath(); g.arc(W / 2, 560, 21 * S, 0, Math.PI * 2); g.stroke();
  g.fillStyle = col; g.lineWidth = 1.5 * S;
  g.beginPath(); g.arc(W / 2, 560, 15 * S, 0, Math.PI * 2); g.fill(); g.stroke();
  g.strokeStyle = '#000'; g.lineWidth = 3 * S;
  g.beginPath(); g.moveTo(x0 + 20 * S, y0 + 16 * S); g.lineTo(x0 + 20 * S, y0 + 32 * S); g.lineTo(x0 + 30 * S, y0 + 32 * S); g.stroke();
  // logo
  try {
    const img = new Image(); img.src = new URL('../assets/lt-website-header-white.svg', import.meta.url).href;
    await img.decode();
    const lw = 360, lh = lw * (img.naturalHeight / img.naturalWidth || 0.25);
    g.drawImage(img, (W - lw) / 2, 90, lw, lh);
  } catch { /* no logo: the text below still says who */ }
  g.textAlign = 'center'; g.fillStyle = '#fff';
  const fit = (text, px, font, max) => { let p = px; do { g.font = font.replace('{px}', p); p -= 4; } while (g.measureText(text).width > max && p > 40); };
  const title = t('share.badgeTitle', { name, badge: t('badge.' + badgeKey) });
  fit(title, 120, 'italic {px}px Instrument, serif', W - 140);
  g.fillText(title, W / 2, 960);
  g.font = '500 40px Archivo, sans-serif'; g.fillStyle = '#bdbdbd';
  g.fillText(t('share.badgeSub', { month: fmtMonth(month), n: videos }), W / 2, 1040);
  g.font = '600 34px Archivo, sans-serif'; g.fillStyle = '#fff';
  g.fillText(`${CONFIG.programName} · ${CONFIG.brandName}`, W / 2, 1220);
  g.font = '400 28px Archivo, sans-serif'; g.fillStyle = '#8a8a8a';
  g.fillText(t('share.badgeJoin'), W / 2, 1270);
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
