import 'lenis/dist/lenis.css';
import type Lenis from 'lenis';

let lenis: Lenis | null = null;

export type LenisSetup = (instance: Lenis) => void | (() => void);

const setups = new Set<LenisSetup>();
const teardowns = new Map<LenisSetup, () => void>();

function runSetup(setup: LenisSetup, instance: Lenis): void {
  const teardown = setup(instance);
  if (typeof teardown === 'function') teardowns.set(setup, teardown);
}

export function onLenisReady(setup: LenisSetup): () => void {
  setups.add(setup);
  if (lenis) runSetup(setup, lenis);
  return () => {
    teardowns.get(setup)?.();
    teardowns.delete(setup);
    setups.delete(setup);
  };
}

export function mountSmoothScroll(): void {
  if (typeof window === 'undefined') return;
  if (lenis) {
    document.documentElement.classList.add('lenis', 'lenis-smooth');
    return;
  }
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  void import('lenis').then(({ default: LenisCtor }) => {
    if (lenis) return;
    lenis = new LenisCtor({
      autoRaf: true,
      anchors: true,
      allowNestedScroll: true,
      stopInertiaOnNavigate: true,
    });
    document.documentElement.classList.add('lenis', 'lenis-smooth');
    for (const setup of setups) runSetup(setup, lenis);
  });
}

export function scrollToY(value: number): void {
  if (lenis) {
    lenis.scrollTo(value, { duration: 0.9 });
    return;
  }
  window.scrollTo({ top: value, behavior: 'smooth' });
}
