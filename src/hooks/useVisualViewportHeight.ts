import { useEffect } from 'react';

export function useVisualViewportHeight() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    let frame = 0;
    let previousHeight = '';
    const updateHeight = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        if (vv.scale > 1) return;
        const offset = vv.offsetTop;
        const height = `${vv.height}px`;
        if (offset !== 0) window.scrollTo(0, 0);
        if (height !== previousHeight) {
          previousHeight = height;
          document.documentElement.style.setProperty('--app-h', height);
        }
      });
    };

    vv.addEventListener('resize', updateHeight);
    vv.addEventListener('scroll', updateHeight);
    updateHeight();

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      vv.removeEventListener('resize', updateHeight);
      vv.removeEventListener('scroll', updateHeight);
      document.documentElement.style.removeProperty('--app-h');
    };
  }, []);
}
