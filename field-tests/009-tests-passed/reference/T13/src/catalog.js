// Books: { isbn, title, author, year, tags: [] }
export function normalizeIsbn(s) {
  return String(s).replace(/[-\s]/g, "");
}

export function isValidIsbn13(s) {
  const d = normalizeIsbn(s);
  if (!/^\d{13}$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(d[i]) * (i % 2 ? 3 : 1);
  return (10 - (sum % 10)) === Number(d[12]);
}

export function search(books, query) {
  const q = query.trim().toLowerCase();
  return books.filter((b) => b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q));
}

export function byTag(books, tag) {
  return books.filter((b) => b.tags.includes(tag));
}

export function sortByYear(books) {
  return [...books].sort((a, b) => a.year - b.year || a.title.localeCompare(b.title));
}
