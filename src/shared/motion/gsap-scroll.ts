import { onLenisReady } from '@/shared/smooth-scroll';

type Runtime = {
  gsap: typeof import('gsap').gsap;
  ScrollTrigger: typeof import('gsap/ScrollTrigger').ScrollTrigger;
};

type Target = { el: HTMLElement; speed: number };

let runtime: Runtime | null = null;
let active: Array<{ kill: () => void }> = [];
let touched: HTMLElement[] = [];
let mounted = new Set<HTMLElement>();

const REDUCED = '(prefers-reduced-motion: reduce)';
const STAGGER_SELECTOR = '[data-gsap-stagger]';
const ITEM_SELECTOR = '[data-gsap-item]';
const PARALLAX_SELECTOR = '[data-gsap-parallax]';

function hasTargets(): boolean {
  return Boolean(document.querySelector(STAGGER_SELECTOR) || document.querySelector(PARALLAX_SELECTOR));
}

function inViewport(el: HTMLElement): boolean {
  return el.getBoundingClientRect().top < window.innerHeight * 0.9;
}

export async function loadRuntime(): Promise<Runtime | null> {
  if (runtime) return runtime;
  const [gsapModule, stModule] = await Promise.all([
    import('gsap'),
    import('gsap/ScrollTrigger'),
  ]);
  gsapModule.gsap.registerPlugin(stModule.ScrollTrigger);
  runtime = { gsap: gsapModule.gsap, ScrollTrigger: stModule.ScrollTrigger };
  onLenisReady((lenis) => {
    const update = () => stModule.ScrollTrigger.update();
    lenis.on('scroll', update);
    return () => {
      if (typeof lenis.off === 'function') lenis.off('scroll', update);
    };
  });
  return runtime;
}

function buildStagger(rt: Runtime): void {
  const { gsap } = rt;

  for (const container of document.querySelectorAll<HTMLElement>(STAGGER_SELECTOR)) {
    if (mounted.has(container)) continue;
    const items = Array.from(container.querySelectorAll<HTMLElement>(ITEM_SELECTOR));
    if (!items.length) continue;
    mounted.add(container);
    touched.push(container, ...items);

    const now = items.filter(inViewport);
    const later = items.filter((item) => !inViewport(item));

    if (now.length) {
      active.push(
        gsap.from(now, {
          y: 16,
          autoAlpha: 0,
          duration: 0.6,
          ease: 'power2.out',
          stagger: 0.06,
          overwrite: 'auto',
        }),
      );
    }

    if (later.length) {
      const tween = gsap.from(later, {
        y: 24,
        autoAlpha: 0,
        duration: 0.7,
        ease: 'power3.out',
        stagger: 0.08,
        overwrite: 'auto',
        scrollTrigger: {
          trigger: container,
          start: 'top 88%',
          once: true,
        },
      });
      if (tween.scrollTrigger) active.push(tween.scrollTrigger);
    }
  }
}

function buildParallax(rt: Runtime): void {
  const { gsap } = rt;
  const targets: Target[] = [];

  for (const el of document.querySelectorAll<HTMLElement>(PARALLAX_SELECTOR)) {
    if (mounted.has(el)) continue;
    mounted.add(el);
    touched.push(el);
    const speed = Number(el.dataset.gsapSpeed ?? '5');
    targets.push({ el, speed: Number.isFinite(speed) ? speed : 5 });
  }

  for (const { el, speed } of targets) {
    gsap.set(el, { scale: 1.06, willChange: 'transform' });
    const tween = gsap.fromTo(
      el,
      { yPercent: -speed },
      {
        yPercent: speed,
        ease: 'none',
        scrollTrigger: {
          trigger: el,
          start: 'top bottom',
          end: 'bottom top',
          scrub: true,
        },
      },
    );
    if (tween.scrollTrigger) active.push(tween.scrollTrigger);
  }
}

export async function mountGsapScroll(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (window.matchMedia(REDUCED).matches) return;
  if (!hasTargets()) return;

  const rt = await loadRuntime();
  if (!rt) return;
  buildStagger(rt);
  buildParallax(rt);
  rt.ScrollTrigger.refresh();
}

export function destroyGsapScroll(): void {
  for (const instance of active) instance.kill();
  active = [];
  mounted = new Set();
  if (runtime && touched.length) {
    runtime.gsap.set(touched, { clearProps: 'all' });
  }
  touched = [];
}
