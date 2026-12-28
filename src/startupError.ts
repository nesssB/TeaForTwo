/** Traduce los fallos de arranque más habituales a algo que se pueda arreglar. */
export function explainStartupError(error: unknown): string {
  const text = error instanceof Error ? `${(error as { code?: string }).code ?? ''} ${error.message}`.trim() : String(error);
  if (/TokenInvalid|invalid token/i.test(text)) {
    return 'El DISCORD_TOKEN del archivo .env (o .env.dev, si usas "npm run dev") no es válido. Copia de nuevo el token del portal.';
  }
  return `No se pudo arrancar: ${text}`;
}
