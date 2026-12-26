// Pulli ("dot" in Tamil): the red dot of the logo with a face, an apple cap and striped socks, like the
// first locking dancers. It stands in the kids' scene, looks at the finger, points at the next thing to
// do, sleeps when the day is done, and plays Lock It! with the child.
//
//   pulli(mood)            -> SVG text. Moods are CSS classes (app/kids.css):
//                             wave, point, hop, cheer, sleep, dance, stomp, lock-0 / 1 / 2
//   setMood(svg, mood)     changes the mood
//   lookAt(svg, x, y)      turns the eyes to a point on the screen
const leg = (x, dir) => `<g class="p-leg ${dir < 0 ? 'l' : 'r'}"><path class="limb" d="M${x} 94V136"/><path class="sock" d="M${x} 111V134"/><path class="shoe" d="M${x - 5 * dir} 131h${12 * dir}q${9 * dir} 1 ${9 * dir} 11h${-21 * dir}z"/></g>`;
const arm = (x, dir) => `<g class="p-arm ${dir < 0 ? 'l' : 'r'}"><path class="limb" d="M${x} 68q${13 * dir} 9 ${13 * dir} 29"/><circle class="glove" cx="${x + 13 * dir}" cy="102" r="10.500"/></g>`;

export const pulli = (mood = '') => `<svg class="pulli-svg ${mood}" viewBox="-16 -14 152 160" aria-hidden="true">
  <ellipse class="p-shade" cx="60" cy="143" rx="34" ry="3.500"/>
  <g class="p-all">${leg(48, -1)}${leg(72, 1)}
    <g class="p-top">${arm(23, -1)}${arm(97, 1)}
      <circle class="p-ball" cx="60" cy="62" r="39"/>
      <g class="p-open"><circle class="p-eye" cx="46" cy="60" r="11"/><circle class="p-eye" cx="74" cy="60" r="11"/><g class="p-look"><circle class="p-pup" cx="46" cy="61" r="5.500"/><circle class="p-pup" cx="74" cy="61" r="5.500"/></g></g>
      <path class="p-shut" d="M36 62q10 7 20 0M64 62q10 7 20 0"/>
      <path class="p-smile" d="M49 78q11 10 22 0"/>
      <g class="p-cap"><path d="M21 43C6 20 32-6 62-5 96-5 113 18 99 41 76 27 44 29 21 43z"/><path d="M13 50C24 34 50 28 71 33 60 44 36 53 20 55q-9 1-7-5z"/><circle cx="62" cy="-6" r="4.500"/></g>
    </g>
    <g class="p-zz"><path d="M98 22h10l-10 12h10"/><path d="M112 2h8l-8 9h8"/></g>
  </g></svg>`;

const MOODS = ['wave', 'point', 'hop', 'cheer', 'sleep', 'dance', 'stomp', 'lock-0', 'lock-1', 'lock-2'];
export function setMood(svg, mood) {
  svg.classList.remove(...MOODS);
  void svg.getBoundingClientRect(); // so that the same mood can start again
  if (mood) svg.classList.add(...mood.split(' '));
}

export function lookAt(svg, x, y) {
  const r = svg.getBoundingClientRect();
  const dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height * 0.46), d = Math.hypot(dx, dy) || 1;
  svg.querySelector('.p-look').style.transform = `translate(${(dx / d * 5).toFixed(1)}px, ${(dy / d * 5).toFixed(1)}px)`;
}
