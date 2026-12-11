/**
 * The freeze's mark is a quarter rest: a beat with no note that the tune still counts.
 * `REST` draws it in a 24 by 24 box, and `REST_BOX` is the part of that box it fills, so the
 * mark's edges are the edges of what is drawn.
 */
export const REST = '<path d="M9.6 2l5.6 6.8c-1.8 1.6-2 3.2-.8 4.9l2 2.9c-2.9-1-4.9-.2-4.7 1.6.1 1.1.9 1.9 2.1 2.9l-.6.7c-3.2-1.5-5.1-3.4-4.8-5.3.3-1.8 2.3-2.6 4.7-2.1L8.6 9.8c2-1.7 2.7-3.3 1.5-5.1L9 2.5z" fill="currentColor" stroke="currentColor" stroke-width=".8" stroke-linejoin="round"/>';
export const REST_BOX = [6.5, 1, 11, 22] as const;
/** The rest, `tall` px high. */
export const rest = (tall: number, className = ''): string => {
  const [, , w, h] = REST_BOX;
  return `<svg${className ? ` class="${className}"` : ''} width="${Math.round((w * tall * 10) / h) / 10}" height="${tall}" viewBox="${REST_BOX.join(' ')}" aria-hidden="true">${REST}</svg>`;
};
