/** Traduce los fallos de arranque más habituales a algo que se pueda arreglar. */
export function explainStartupError(error: unknown): string {
  const text = error instanceof Error ? `${(error as { code?: string }).code ?? ''} ${error.message}`.trim() : String(error);
  if (/disallowed ?intents|privileged intent/i.test(text)) {
    return 'Discord ha rechazado la conexión: activa "Message Content Intent" en Discord Developers > TeaForTwo > Bot, guarda y vuelve a arrancar.';
  }
  if (/TokenInvalid|invalid token/i.test(text)) {
    return 'El DISCORD_TOKEN del archivo .env no es válido. Copia de nuevo el token del portal.';
  }
  return `No se pudo arrancar: ${text}`;
}
