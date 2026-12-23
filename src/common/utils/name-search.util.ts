/**
 * Accent- and case-insensitive name search for Greek (and Latin) names.
 *
 * Imported customers are often saved without accents ("Ολινα Κουργιαντακη") while staff type
 * "Ολίνα Κουργιαντάκη", or the other way round; ILIKE treats those as different names. Both
 * sides are folded in SQL: lower-cased, accents removed, final sigma treated as sigma.
 * No database extension is needed.
 */
const FOLD_PAIRS: Array<[string, string]> = [
  ['άἀἁὰᾶ', 'α'], ['έὲ', 'ε'], ['ήὴῆ', 'η'], ['ίϊΐὶῖ', 'ι'], ['όὸ', 'ο'], ['ύϋΰὺῦ', 'υ'], ['ώὼῶ', 'ω'], ['ς', 'σ'],
  ['ΑΆ', 'α'], ['Β', 'β'], ['Γ', 'γ'], ['Δ', 'δ'], ['ΕΈ', 'ε'], ['Ζ', 'ζ'], ['ΗΉ', 'η'], ['Θ', 'θ'],
  ['ΙΊΪ', 'ι'], ['Κ', 'κ'], ['Λ', 'λ'], ['Μ', 'μ'], ['Ν', 'ν'], ['Ξ', 'ξ'], ['ΟΌ', 'ο'], ['Π', 'π'],
  ['Ρ', 'ρ'], ['Σ', 'σ'], ['Τ', 'τ'], ['ΥΎΫ', 'υ'], ['Φ', 'φ'], ['Χ', 'χ'], ['Ψ', 'ψ'], ['ΩΏ', 'ω'],
];
const FOLD_FROM = FOLD_PAIRS.map(([from]) => from).join('');
const FOLD_TO = FOLD_PAIRS.map(([from, to]) => to.repeat(Array.from(from).length)).join('');

/** The same folding in JavaScript, for values compared with a foldSql() expression. */
export function foldText(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ς/g, 'σ');
}

/** SQL expression: the folded (lower-case, accent-free) form of a text expression. */
export function foldSql(expr: string): string {
  return `translate(lower(${expr}), '${FOLD_FROM}', '${FOLD_TO}')`;
}

/**
 * SQL condition: the person's full name (either order) matches the search parameter, ignoring
 * accents and case. `param` is the placeholder as written in the query (":search", "$3"); its
 * value must already be wrapped in % signs.
 */
export function foldedNameMatch(firstNameExpr: string, lastNameExpr: string, param: string): string {
  const first = `COALESCE(${firstNameExpr}, '')`;
  const last = `COALESCE(${lastNameExpr}, '')`;
  const needle = foldSql(`CAST(${param} AS TEXT)`);
  return `(${foldSql(`CONCAT(${first}, ' ', ${last})`)} LIKE ${needle} OR ${foldSql(`CONCAT(${last}, ' ', ${first})`)} LIKE ${needle})`;
}
