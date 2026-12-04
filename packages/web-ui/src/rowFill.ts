import type { CSSProperties } from 'react';

/**
 * For the last card of a row of cards (`.ccs`) of `cols` columns holding `n`: spans the columns its row leaves empty, so the row
 * never ends half empty (a narrow window, two to a row, gives an odd last card the whole row in blocks.css).
 */
export const rowFill = (i: number, n: number, cols: number): CSSProperties | undefined =>
  i === n - 1 && n % cols ? ({ '--fill': `span ${cols - (n % cols) + 1}` } as CSSProperties) : undefined;
