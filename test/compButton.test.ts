import { existsSync } from 'node:fs';
import type { Interaction } from 'discord.js';
import { beforeEach, expect, it, vi } from 'vitest';
import { compCommands } from '../src/commands/comp.js';
import { handleCompButton } from '../src/commands/compButton.js';
import type { Context } from '../src/commands/types.js';
import { Store } from '../src/db/store.js';
import { translator } from '../src/i18n/index.js';
import { type CompList, CompSource } from '../src/tft/comps.js';

// Sin esperar a que se paren los dados.
vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn() }));

interface Answer {
  content?: string;
  flags?: number;
  embeds: { data: { title: string } }[];
  components?: { toJSON(): { components: { custom_id: string; label: string }[] } }[];
}

const champions = ['Annie', 'Ashe', 'Jax', 'Vi', 'Zac'];
let list: CompList;
let comps: CompSource;
let meta: CompSource;
let store: Store;

beforeEach(() => {
  store = new Store(':memory:');
  list = {
    patch: '19.2',
    comps: champions.map((name, i) => ({ name, tier: i < 2 ? 'S' : 'A', style: i % 2 ? 'Slow Roll (6)' : 'Fast 8', champions: [name], traits: [] })),
    names: champions,
    translations: {},
  };
  comps = new CompSource(store, async () => list);
  meta = new CompSource(store, async () => ({ ...list, comps: list.comps.map((comp) => ({ ...comp, name: `Meta-${comp.name}` })) }), Date.now, 'metatft');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const button = (answer: Answer) => answer.components?.[0]?.toJSON().components[0];
const titles = (answer: Answer) => answer.embeds.map(({ data }) => data.title.split(' ')[0]!);

async function use(name: string, values: Record<string, string> = {}, reply = vi.fn()): Promise<Answer> {
  const interaction = { user: { id: 'u' }, options: { getString: (option: string) => values[option] ?? null } };
  const context = { comps: { tftactics: comps, metatft: meta }, interaction, store, reply, settings: { locale: 'es' }, t: translator('es') } as unknown as Context;
  await compCommands.find((command) => command.name === name)!.run(context);
  return reply.mock.lastCall![0];
}

async function press(customId: string, { diceFail = false } = {}) {
  const interaction = {
    isButton: () => true,
    inCachedGuild: () => true,
    customId,
    guildId: 'g',
    channelId: '7',
    deferred: false,
    replied: false,
    deferUpdate: vi.fn(async () => void (interaction.deferred = true)),
    update: vi.fn(async (_content: unknown) => void (interaction.replied = true)),
    editReply: vi.fn(async (_content: unknown) => {}),
    reply: vi.fn(async (_content: unknown) => {}),
    followUp: vi.fn(async (content: { files?: unknown }) => {
      if (content.files && diceFail) throw new Error('sin permiso');
      return { id: 'nuevo' };
    }),
  };
  await handleCompButton(interaction as unknown as Interaction, { store });
  const sent = [...interaction.followUp.mock.calls, ...interaction.editReply.mock.calls].map(([content]) => content as Answer & { files?: unknown });
  return { interaction, answer: sent.find((content) => !content.files && (content.embeds || content.content))! };
}

it('sin filtros saca todas antes de repetir, y quita el botón anterior', async () => {
  let answer = await use('compo');
  const seen = titles(answer);
  for (let i = 0; i < 4; i++) {
    expect(button(answer)?.label).toBe('Otra');
    const pressed = await press(button(answer)!.custom_id);
    expect(pressed.interaction.editReply).toHaveBeenNthCalledWith(1, { components: [] });
    answer = pressed.answer;
    seen.push(...titles(answer));
  }
  expect([...seen].sort()).toEqual(champions);
  // Ya han salido todas: empieza otra vez, sin dar la última.
  expect(titles((await press(button(answer)!.custom_id)).answer)).not.toEqual(seen.slice(-1));
});

it('sigue con la web de quien usó el comando, aunque luego la cambie', async () => {
  store.setCompSource('u', 'metatft');
  const answer = await use('compo');
  expect(titles(answer)[0]).toMatch(/^Meta-/);
  store.setCompSource('u', 'tftactics');
  expect(titles((await press(button(answer)!.custom_id)).answer)[0]).toMatch(/^Meta-/);
  expect(titles(await use('compo'))[0]).not.toMatch(/^Meta-/);
});

it('mantiene los filtros', async () => {
  let answer = await use('compo', { tier: 'S' });
  for (let i = 0; i < 4; i++) {
    expect(['Annie', 'Ashe']).toContain(titles(answer)[0]);
    answer = (await press(button(answer)!.custom_id)).answer;
  }
  const avoiding = await use('compo', { evitar: 'jax' });
  expect(button(avoiding)?.label).toBe('Otras');
  const { answer: rest } = await press(button(avoiding)!.custom_id);
  expect(rest.content).toContain('Evitando **Jax**, te enseño 1 de 4');
  expect([...titles(avoiding), ...titles(rest)].sort()).toEqual(['Annie', 'Ashe', 'Vi', 'Zac']);
});

it('en /compo-double saca otra pareja', async () => {
  const first = await use('compo-double', { evitar: 'zac' });
  expect(button(first)?.label).toBe('Otra pareja');
  const { answer } = await press(button(first)!.custom_id);
  expect([...titles(first), ...titles(answer)].sort()).toEqual(['Annie', 'Ashe', 'Jax', 'Vi']);
  expect(answer.content).toContain('para Double Up');
});

it('no hay botón si no quedan más', async () => {
  expect(button(await use('compo', { buscar: 'annie' }))).toBeUndefined();
  expect(button(await use('compo-double', { tier: 'S' }))).toBeUndefined();
});

it('dos pulsaciones seguidas solo sacan una', async () => {
  const id = button(await use('compo'))!.custom_id;
  const both = await Promise.all([press(id), press(id)]);
  expect(both.filter(({ answer }) => answer)).toHaveLength(1);
});

it('si falla, avisa en privado y se puede volver a pulsar', async () => {
  const id = button(await use('compo'))!.custom_id;
  vi.spyOn(comps, 'pickSome').mockRejectedValueOnce(new Error('caída'));
  const { answer, interaction } = await press(id);
  expect(answer).toEqual({ content: expect.stringContaining('No he podido leer'), flags: 64 });
  expect(interaction.editReply).not.toHaveBeenCalled();
  expect((await press(id)).answer.embeds).toHaveLength(1);
});

it('un botón de antes de reiniciar se quita y lo explica solo a quien pulsa', async () => {
  const { answer, interaction } = await press('comp:again:viejo');
  expect(interaction.update).toHaveBeenCalledWith({ components: [] });
  expect(answer).toEqual({ content: expect.stringContaining('Usa el comando otra vez'), flags: 64 });
});

it('no toca los botones de música', async () => {
  const { interaction } = await press('music:skip');
  expect(interaction.deferUpdate).not.toHaveBeenCalled();
  expect(interaction.update).not.toHaveBeenCalled();
});

it('antes de la composición salen los dados, que después se quitan', async () => {
  const reply = vi.fn();
  const answer = await use('compo', {}, reply);
  expect(reply).toHaveBeenCalledTimes(2);
  const [file] = reply.mock.calls[0]![0].files as { attachment: string }[];
  expect(existsSync(file!.attachment)).toBe(true);
  expect(answer).toMatchObject({ attachments: [] });
  const { interaction } = await press(button(answer)!.custom_id);
  expect(interaction.followUp).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ files: [expect.anything()] }));
  expect(interaction.editReply).toHaveBeenLastCalledWith(expect.objectContaining({ message: 'nuevo', attachments: [] }));
});

it('si los dados fallan, la composición sale igual', async () => {
  const reply = vi.fn().mockRejectedValueOnce(new Error('sin permiso'));
  const answer = await use('compo', {}, reply);
  expect(answer.embeds).toHaveLength(1);
  expect((await press(button(answer)!.custom_id, { diceFail: true })).answer.embeds).toHaveLength(1);
});

it('fuera del canal de los comandos no saca nada', async () => {
  const id = button(await use('compo'))!.custom_id;
  store.setCommandChannel('g', '42');
  const { interaction } = await press(id);
  expect(interaction.reply).toHaveBeenCalledExactlyOnceWith({ content: expect.stringContaining('los comandos van en <#42>'), flags: 64 });
  expect(interaction.followUp).not.toHaveBeenCalled();
});
