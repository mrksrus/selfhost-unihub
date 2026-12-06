// Escapes a search term for a parameterized LIKE so `%`, `_` and `\` match
// themselves; the caller adds the surrounding wildcards. One copy, because a
// route that forgets a character turns a typed `%` into "match everything".
function escapeLike(value: unknown) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

// One `?` per item, for a parameterized IN (...).
const placeholders = (items: readonly unknown[]) => items.map(() => '?').join(', ');

// A DATETIME as the pool reads it (a Date, or text in UTC) as an ISO time.
const utcIso = (value: unknown) => (value instanceof Date ? value : new Date(`${String(value).replace(' ', 'T')}Z`)).toISOString();

export { escapeLike, placeholders, utcIso };
