/** "Kai'Sa" y "kaisa" son la misma clave, y "Barón" y "Baron" también. */
export function nameKey(name: string): string {
  return name.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Nombres que encajan con lo escrito: el exacto; si no, los que tienen una palabra que empieza así; si no, los que lo contienen. */
export function matchNames(text: string, names: Iterable<string>): string[] {
  const key = nameKey(text);
  if (!key) return [];
  const all = [...new Set(names)];
  const tests = [
    (name: string) => nameKey(name) === key,
    (name: string) => name.split(/\s+/).some((_word, i, words) => nameKey(words.slice(i).join('')).startsWith(key)),
    (name: string) => key.length > 2 && nameKey(name).includes(key),
  ];
  for (const test of tests) {
    const found = all.filter(test);
    if (found.length > 0) return found;
  }
  return [];
}
