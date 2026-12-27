import es from './es.json' with { type: 'json' };

export type MessageKey = keyof typeof es;
export type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

/** Para añadir un idioma: crea su JSON con las mismas claves y ponlo aquí. */
const catalogs: Record<string, Record<MessageKey, string>> = { es };

export function translator(locale: string): Translate {
  const catalog = catalogs[locale] ?? es;
  return (key, values = {}) => catalog[key].replace(/\{(\w+)\}/g, (whole, name) => String(values[name] ?? whole));
}
