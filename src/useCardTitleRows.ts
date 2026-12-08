import { useLayoutEffect, type RefObject } from 'react';

export function useCardTitleRows(container: RefObject<HTMLElement | null>, cardSelector: string, titleSelector: string) {
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    let frame = 0;
    let lastWidth = 0;

    const align = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const cards = [...root.querySelectorAll<HTMLElement>(cardSelector)];
        if (!cards.length) return;
        cards.forEach((card) => card.classList.remove('tall-title'));
        const firstTitle = cards[0].querySelector<HTMLElement>(titleSelector);
        const lineHeight = parseFloat(getComputedStyle(firstTitle || cards[0]).lineHeight) || 16;
        const rows = new Map<number, HTMLElement[]>();
        for (const card of cards) {
          const top = Math.round(card.getBoundingClientRect().top);
          rows.set(top, [...(rows.get(top) || []), card]);
        }
        for (const row of rows.values()) {
          const tall = row.some((card) => {
            const title = card.querySelector<HTMLElement>(titleSelector);
            return Boolean(title && title.scrollHeight > lineHeight * 1.35);
          });
          if (tall) row.forEach((card) => card.classList.add('tall-title'));
        }
      });
    };

    align();
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width || 0;
      if (width !== lastWidth) { lastWidth = width; align(); }
    });
    observer.observe(root);
    const mutations = new MutationObserver(align);
    mutations.observe(root, { childList: true });
    document.fonts?.ready.then(align).catch(() => {});
    return () => { cancelAnimationFrame(frame); observer.disconnect(); mutations.disconnect(); };
  }, [container, cardSelector, titleSelector]);
}
