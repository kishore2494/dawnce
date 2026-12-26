// Paying fees, for the parent app, and the receipt (also used by the portal).
//
// Three ways to pay, best first, depending on what the coach set up in Settings:
//   1. Online (Razorpay: UPI, card, netbanking, wallets). The fee turns paid by
//      itself and a receipt comes by push. Needs settings.pay_online.
//   2. UPI straight to the coach (settings.upi_id): opens GPay, PhonePe, Paytm…
//      with the amount filled in; the parent then taps "I've paid" and the coach
//      confirms with one tap.
//   3. Neither: "Pay the coach as usual", with a WhatsApp button.
import { esc, money, fmtMonth, fmtDate, today, waLink } from './util.js?v=202612262056';
import { t } from './i18n.js?v=202612262056';
import { modal, toast } from './ui.js?v=202612262056';
import { openUpiNative, canShareNative, shareNative } from './push.js?v=202612262056';

/** 'paid' | 'waived' | 'claimed' (parent says paid) | 'overdue' | 'due' */
export function feeState(f) {
  if (f.status === 'paid') return 'paid';
  if (f.status === 'waived') return 'waived';
  if (f.claimed_at) return 'claimed';
  if (f.due_on && f.due_on < today()) return 'overdue';
  return 'due';
}
export const PILL = { paid: 'ok', waived: 'faint', claimed: 'info', overdue: 'bad', due: 'warn' };
export const feeLabel = f => t('fee.state.' + feeState(f));

/** Fees the parent can pay now (due or overdue, not already reported as paid). */
export const payable = fees => fees.filter(f => f.status === 'due' && !f.claimed_at && Number(f.amount) > 0)
  .sort((a, b) => a.month.localeCompare(b.month));

let rzpLoad;
function loadRazorpay() {
  rzpLoad ||= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => ok(window.Razorpay);
    s.onerror = () => { rzpLoad = null; fail(new Error(t('err.offline'))); };
    document.head.append(s);
  });
  return rzpLoad;
}

const upiLink = (st, amount, note) => 'upi://pay?' + new URLSearchParams({
  pa: st.upi_id, pn: st.upi_name || st.studio_name || 'Coach', am: Number(amount).toFixed(2), cu: 'INR', tn: note.slice(0, 50),
}).toString();

/**
 * The pay sheet for these fees.
 * ctx: { store, settings, students, profile, onDone() }  onDone runs after a payment or a claim.
 */
export function openPay(fees, ctx) {
  const st = ctx.settings;
  const name = id => (ctx.students.find(s => s.id === id)?.name || '').split(' ')[0];
  const total = fees.reduce((n, f) => n + Number(f.amount), 0);
  const note = `${st.studio_name || 'Dawnce'} fee ${fees.map(f => `${name(f.student_id)} ${f.month}`).join(', ')}`;
  const rows = fees.map(f => `<tr><td>${esc(name(f.student_id))}</td><td>${fmtMonth(f.month)}</td><td class="r">${money(f.amount)}</td></tr>`).join('');
  const wa = waLink(st.coach_whatsapp, t('pay.waText', { amount: money(total), what: fees.map(f => `${name(f.student_id)} ${fmtMonth(f.month)}`).join(', ') }));
  const m = modal(`
    <h2>${t('pay.title', { amount: money(total) })}</h2>
    <table class="mini pay-items"><tbody>${rows}</tbody></table>
    <div class="stack" style="margin-top:14px">
      ${st.pay_online ? `<button class="wide" data-pay="online">${t('pay.online')}</button><div class="small faint center">${t('pay.onlineHint')}</div>` : ''}
      ${st.upi_id ? `
        <a class="btn ${st.pay_online ? 'ghost' : ''} wide" data-pay="upi" href="${esc(upiLink(st, total, note))}">${t('pay.upi')}</a>
        <div class="small muted center">${t('pay.upiTo', { name: esc(st.upi_name || st.studio_name || '') })} <b class="mono">${esc(st.upi_id)}</b>
          <button type="button" class="link small" data-copy="${esc(st.upi_id)}">${t('pay.copy')}</button></div>
        <div class="small center upi-none" hidden>${t('pay.noUpiApp')}</div>
        <form class="stack claim" hidden>
          <div class="small">${t('pay.claimAsk')}</div>
          <input name="ref" inputmode="numeric" maxlength="40" placeholder="${t('pay.refPh')}" aria-label="${t('pay.refPh')}">
          <div class="row"><button type="button" class="ghost grow" data-close>${t('pay.notYet')}</button><button type="submit" class="grow">${t('pay.iPaid')}</button></div>
        </form>
        <button type="button" class="link small center" data-show-claim>${t('pay.alreadyPaid')}</button>` : ''}
      ${!st.pay_online && !st.upi_id ? `<div class="muted">${t('pay.asUsual')}</div>${wa ? `<a class="btn ghost wide" href="${esc(wa)}" target="_blank" rel="noopener">${t('me.message')}</a>` : ''}` : ''}
      <button type="button" class="ghost wide" data-close>${t('cancel')}</button>
    </div>`);
  const el = m.el;
  const claim = el.querySelector('form.claim');
  const noUpi = () => { const n = el.querySelector('.upi-none'); if (n) n.hidden = false; };
  const showClaim = (focus = true) => { if (claim) { claim.hidden = false; el.querySelector('[data-show-claim]')?.remove(); if (focus) claim.querySelector('input').focus(); } };
  el.addEventListener('click', async e => {
    const copy = e.target.closest('[data-copy]');
    if (copy) { navigator.clipboard?.writeText(copy.dataset.copy).then(() => toast(t('pay.copied')), () => {}); return; }
    if (e.target.closest('[data-show-claim]')) return showClaim(true);
    // The UPI app opens; when the parent comes back, ask whether it went through.
    const upi = e.target.closest('[data-pay=upi]');
    if (upi) {
      // A double tap must not open two payment screens (the parent could pay twice).
      if (upi.dataset.busy) return e.preventDefault();
      upi.dataset.busy = '1';
      setTimeout(() => delete upi.dataset.busy, 4000);
      // In the Android app the app opens GPay, PhonePe… itself and says whether one was there.
      if (window.Capacitor?.isNativePlatform?.()) {
        e.preventDefault();
        const opened = await openUpiNative(upi.getAttribute('href'));
        if (opened === false) { noUpi(); showClaim(false); return; }
        if (opened === true) { showClaim(false); return; }
        location.href = upi.getAttribute('href'); // an older app without openUpi
      }
      // If no UPI app opened (none installed, or a laptop), the page is still on screen.
      const t0 = Date.now();
      setTimeout(() => { if (!document.hidden && Date.now() - t0 < 4000) noUpi(); showClaim(false); }, 1600);
      return;
    }
    const btn = e.target.closest('[data-pay=online]');
    if (!btn) return;
    btn.disabled = true; btn.textContent = t('pay.opening');
    try {
      const [Rzp, o] = await Promise.all([loadRazorpay(), ctx.store.payment({ action: 'order', fees: fees.map(f => f.id) })]);
      const rzp = new Rzp({
        key: o.key_id, order_id: o.order_id, amount: o.amount, currency: o.currency, name: o.name, description: o.description,
        prefill: o.prefill, theme: { color: '#151214' },
        handler: async resp => {
          try {
            await ctx.store.payment({ action: 'verify', order_id: resp.razorpay_order_id, payment_id: resp.razorpay_payment_id, signature: resp.razorpay_signature });
            m.close(); toast(t('pay.done')); ctx.onDone?.();
          } catch (err) { toast(t('pay.checkLater')); m.close(); ctx.onDone?.(); }
        },
        modal: { ondismiss: () => { btn.disabled = false; btn.textContent = t('pay.online'); } },
      });
      rzp.on('payment.failed', r => toast(t('pay.failed', { why: r?.error?.description || '' })));
      rzp.open();
    } catch (err) {
      toast(err.message);
      btn.disabled = false; btn.textContent = t('pay.online');
    }
  });
  claim?.addEventListener('submit', async e => {
    e.preventDefault();
    const b = claim.querySelector('[type=submit]');
    b.disabled = true;
    try {
      await ctx.store.claimFeesPaid(fees.map(f => f.id), claim.ref.value.trim());
      m.close(); toast(t('pay.claimed')); ctx.onDone?.();
    } catch (err) { toast(err.message); b.disabled = false; }
  });
  return m;
}

/** Receipt for a paid fee. who: { parent, student, settings } */
export function receiptHtml(f, { parentName, studentName, settings: st }) {
  const method = f.method === 'Online' ? t('pay.methodOnline') : (f.method || '');
  return `<div class="receipt">
    <div class="r-head"><b class="serif">${esc(st.studio_name || 'Dawnce')}</b>${st.studio_address ? `<div class="small muted">${esc(st.studio_address)}</div>` : ''}</div>
    <h2>${t('rc.title')}</h2>
    <table class="mini"><tbody>
      <tr><td>${t('rc.no')}</td><td class="r"><b>${esc(f.receipt_no || '-')}</b></td></tr>
      <tr><td>${t('rc.date')}</td><td class="r">${f.paid_on ? fmtDate(f.paid_on, { day: 'numeric', month: 'short', year: 'numeric' }) : '-'}</td></tr>
      <tr><td>${t('rc.from')}</td><td class="r">${esc(parentName || '-')}</td></tr>
      <tr><td>${t('rc.for')}</td><td class="r">${esc(studentName || '-')} · ${fmtMonth(f.month)}</td></tr>
      <tr><td>${t('rc.method')}</td><td class="r">${esc(method)}${f.reference ? `<div class="small faint mono">${esc(f.reference)}</div>` : ''}</td></tr>
      <tr class="total"><td>${t('rc.amount')}</td><td class="r"><b>${money(f.amount)}</b></td></tr>
    </tbody></table>
  </div>`;
}

export function openReceipt(f, who) {
  const text = `${t('rc.title')} ${f.receipt_no}\n${who.studentName} · ${fmtMonth(f.month)}\n${money(f.amount)} · ${f.paid_on ? fmtDate(f.paid_on, { day: 'numeric', month: 'short', year: 'numeric' }) : ''}\n${who.settings.studio_name || ''}`;
  const m = modal(`${receiptHtml(f, who)}
    <div class="row no-print" style="margin-top:14px">
      <button type="button" class="ghost grow" data-close>${t('close')}</button>
      ${navigator.share || canShareNative() ? `<button type="button" class="grow" data-share>${t('rc.share')}</button>` : `<button type="button" class="grow" data-print>${t('rc.print')}</button>`}
    </div>`);
  m.el.addEventListener('click', e => {
    if (e.target.closest('[data-share]')) {
      if (navigator.share) navigator.share({ title: t('rc.title'), text }).catch(() => {});
      else shareNative(t('rc.title'), text).catch(() => navigator.clipboard?.writeText(text).then(() => toast(t('rc.copied')), () => {}));
    }
    if (e.target.closest('[data-print]')) window.print();
  });
  return m;
}
