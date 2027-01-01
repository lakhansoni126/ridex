// Moves the pinned road of "How a ride works" with the reader. Only scrolling moves it.
import { rideAt } from '../data/ride.mjs';

const SECONDS = 12; // of the example ride, over the whole story
const smooth = (p, from, to) => { const v = Math.min(Math.max((p - from) / (to - from), 0), 1); return v * v * (3 - 2 * v); };

export function start(drive) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData) return;
  const stage = drive.querySelector('.drive-stage');
  const cam = drive.querySelector('.drive-cam');
  const ground = drive.querySelectorAll('.ride-road, .ride-over');
  const find = (name) => Object.fromEntries([...drive.querySelectorAll(`[data-${name}]`)].map((n) => [n.dataset[name], n]));
  const joins = find('join');
  const vehicles = find('vehicle');
  const tags = find('tag');
  let request = 0;

  function draw() {
    request = 0;
    const length = drive.offsetHeight - stage.offsetHeight;
    // While the stage is pinned, the distance between its top and the story's is how far we are.
    const p = Math.min(Math.max((stage.getBoundingClientRect().top - drive.getBoundingClientRect().top) / length, 0), 1);
    // The road eases to rest as the story ends.
    const now = rideAt(SECONDS * Math.sin((p * Math.PI) / 2));
    const slide = `translate3d(0, ${((now.travelled * cam.clientWidth) / 2000).toFixed(2)}px, 0)`;
    ground.forEach((n) => { n.style.transform = slide; });
    now.riders.forEach((r, i) => {
      // The host is there from the start; the others drive up one after another.
      const joined = i ? smooth(p, 0.06 + 0.06 * i, 0.18 + 0.06 * i) : 1;
      joins[r.id].setAttribute('transform', `translate(0 ${((1 - joined) * 800).toFixed(1)})`);
      joins[r.id].setAttribute('opacity', joined.toFixed(2));
      vehicles[r.id].setAttribute('transform', `translate(${r.x.toFixed(2)} ${r.y.toFixed(2)}) rotate(${r.angle.toFixed(2)})`);
      tags[r.id].setAttribute('transform', `translate(${(r.x + 140).toFixed(1)} ${r.y.toFixed(1)})`);
      // Names while the map is live; gone once the host has ended the ride.
      tags[r.id].setAttribute('opacity', (smooth(p, 0.52, 0.62) - smooth(p, 0.88, 0.97)).toFixed(2));
    });
  }
  const wake = () => { request ||= requestAnimationFrame(draw); };
  drive.classList.add('is-live');
  addEventListener('resize', wake);
  new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting) addEventListener('scroll', wake, { passive: true }); else removeEventListener('scroll', wake);
    wake();
  }).observe(drive);
}
