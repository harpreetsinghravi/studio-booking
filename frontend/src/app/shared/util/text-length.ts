/** Counts characters the way the contract does (code points, not UTF-16 units: an emoji is one). */
export const textLength = (value: string): number => Array.from(value).length;
