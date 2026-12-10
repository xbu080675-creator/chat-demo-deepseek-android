/** Optional presentation guidance, not a restriction on the subject matter.
 * Keep user requests for literal text/source formats authoritative. */
export const mathOutputHint = (enabled = true): string => enabled ? [
  'Output formatting preference for this client: when explaining mathematics, use valid LaTeX in Markdown rather than Unicode/plain-text approximations.',
  'Use \\( ... \\) for inline math and \\[ ... \\] or standalone $$ delimiters for display equations. Close all delimiters.',
  'For example: \\[\\int_a^b f(x)\\,dx=\\lim_{n\\to\\infty}\\sum_{i=1}^{n}f(x_i^*)\\Delta x_i\\] and \\(\\Delta x_i=\\frac{b-a}{n}\\).',
  'Use proper LaTeX commands for fractions, roots, integrals, sums, limits, subscripts and matrices. Do not put ordinary rendered formulas inside code fences.',
  'Keep source code in its language-tagged code fences. Do not modify literal code, quotations, or requested plain-text/LaTeX source. Follow the user when they explicitly request a different output format.',
].join('\n') : ''
