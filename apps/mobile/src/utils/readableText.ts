/** Reflow dense horizontal groups at the largest standard and accessibility sizes. */
export function needsTextReflow(fontScale: number): boolean {
  return fontScale >= 1.35;
}

/** Preserve grouping while allowing a long localized balance to break at its commas. */
export function wrapGroupedNumber(text: string): string {
  return text.replace(/,(?=\d)/g, ',\u200B');
}
