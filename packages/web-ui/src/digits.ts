export interface Digit { isD: boolean; notD: boolean; y: number; c: string }

/** Splits "18,42,300" into digits that roll on a strip and characters that do not; a word ("લાખ") stays whole, or its letters break apart. */
export function rollDigits(value: string | number): Digit[] {
  return (String(value).match(/\d|[\p{L}\p{M}]+|[^]/gu) ?? []).map((c) => {
    const d = /\d/.test(c);
    return { isD: d, notD: !d, y: d ? Number(c) * 1.1 : 0, c };
  });
}
