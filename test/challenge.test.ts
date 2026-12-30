import type { ActionRowBuilder, ButtonBuilder, Embed, EmbedBuilder, Interaction } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { challengeCommands, handleChallengeButton } from '../src/commands/challenge.js';
import type { Context } from '../src/commands/types.js';
import { Store } from '../src/db/store.js';
import { translator } from '../src/i18n/index.js';
import { CHALLENGES, pickChallenge } from '../src/tft/challenges.js';
import { type Comp, CompSource } from '../src/tft/comps.js';

// Sin esperar a que se paren los dados.
vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn() }));

const t = translator('es');
const comp = (style: string | null, builds?: Comp['builds']): Comp => ({ name: 'Una', tier: 'A', style, champions: ['Vayne'], traits: [], builds });
const items = [{ champion: 'Vayne', items: ['Blue Buff'] }];
/** Todas las que pueden tocar con esa composición. */
const possible = (one: Comp) => new Set(Array.from({ length: 200 }, (_, i) => pickChallenge(one, () => i / 200).id));

let store: Store;
beforeEach(() => (store = new Store(':memory:')));

describe('condiciones', () => {
  it('solo tocan las que pegan con la composición', () => {
    const slow = possible(comp('Slow Roll (6)', items));
    expect(slow).toContain('threeStars');
    expect(slow).not.toContain('highLevel');
    const fast = possible(comp('Fast 8', items));
    expect(fast).toContain('highLevel');
    expect(fast).not.toContain('lowLevel');
    expect(possible(comp(null))).not.toContain('naked');
  });

  it('todas tienen texto, sin huecos por rellenar', () => {
    const ids = Object.keys(CHALLENGES) as (keyof typeof CHALLENGES)[];
    for (const id of ids) expect(t(`challenge.${id}`, { champion: 'Vayne' })).not.toMatch(/[{}]|undefined/);
    expect(new Set([...possible(comp('Slow Roll (6)', items)), ...possible(comp('Fast 8', items))]).size).toBe(ids.length);
  });
});

async function press(customId: string, userId: string, messageId = 'm1', embeds: Embed[] = []) {
  const interaction = {
    isButton: () => true, inCachedGuild: () => true, customId, guildId: 'g', user: { id: userId }, member: { displayName: userId }, message: { id: messageId, embeds },
    reply: vi.fn(), update: vi.fn(),
  };
  await handleChallengeButton(interaction as unknown as Interaction, { store });
  return interaction;
}

describe('/reto', () => {
  it('da la condición con la composición y un botón que solo vale para quien lo pidió', async () => {
    const source = new CompSource(store, async () => ({ patch: '19.2b', names: [], comps: [comp('Fast 8', items)] }));
    const reply = vi.fn();
    const interaction = { user: { id: 'ana' }, member: { displayName: 'Ana' } };
    await challengeCommands[0]!.run({ comps: { tftactics: source }, interaction, reply, store, settings: { locale: 'es' }, t } as unknown as Context);
    const answer = reply.mock.lastCall![0];
    expect(answer.embeds.map(({ data }: { data: { title: string } }) => data.title)).toEqual(['Reto para Ana', 'Una (tier A)']);
    const { custom_id: id, label } = answer.components[0].toJSON().components[0];
    expect(label).toBe('Cumplido por Ana');

    const other = await press(id, 'luis');
    expect(other.reply).toHaveBeenCalledWith({ content: expect.stringContaining('Este reto es de <@ana>'), flags: 64 });
    expect(other.update).not.toHaveBeenCalled();

    expect((await press(id, 'ana')).update).toHaveBeenCalledWith({ content: expect.stringContaining('su primer reto'), components: [] });
    // Dos pulsaciones en el mismo mensaje cuentan una vez.
    expect((await press(id, 'ana')).update).toHaveBeenCalledWith({ content: expect.stringContaining('su primer reto'), components: [] });
    expect((await press(id, 'ana', 'm2')).update).toHaveBeenCalledWith({ content: expect.stringContaining('Ya lleva 2'), components: [] });
  });

  it('otra persona se lo puede quedar, y entonces solo vale para ella', async () => {
    const embeds = [{ title: 'Reto para ana', description: '**Algo**' }, { title: 'Una (tier A)' }].map((data) => ({ data, toJSON: () => data })) as unknown as Embed[];
    const own = await press('challenge:take:broke:ana', 'ana');
    expect(own.reply).toHaveBeenCalledWith({ content: 'Este reto ya es tuyo.', flags: 64 });
    expect(own.update).not.toHaveBeenCalled();

    const { update } = await press('challenge:take:broke:ana', 'luis', 'm1', embeds);
    const next = update.mock.lastCall![0] as { content: string; embeds: [EmbedBuilder, Embed]; components: [ActionRowBuilder<ButtonBuilder>] };
    expect(next.content).toContain('<@luis> se ha quedado con el reto de <@ana>');
    expect(next.embeds[0].data).toMatchObject({ title: 'Reto para luis', description: '**Algo**' });
    expect(next.embeds[1]).toBe(embeds[1]);
    expect(next.components[0].toJSON().components[0]).toMatchObject({ label: 'Cumplido por luis' });
    const [done, take] = next.components[0].toJSON().components.map((button) => (button as { custom_id: string }).custom_id);

    expect((await press(done!, 'ana')).update).not.toHaveBeenCalled();
    expect((await press(done!, 'luis')).update).toHaveBeenCalledWith({ content: expect.stringContaining('<@luis> ha cumplido su primer reto'), components: [] });
    // Ya cumplido, no se puede quitar.
    const late = await press(take!, 'ana', 'm1', embeds);
    expect(late.reply).toHaveBeenCalledWith({ content: expect.stringContaining('Llegas tarde'), flags: 64 });
    expect(late.update).not.toHaveBeenCalled();
  });

  it('no toca otros botones', async () => {
    const { reply, update } = await press('music:skip', 'ana');
    expect(reply).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
});

it('/reto-top ordena por retos cumplidos, solo los del servidor, y los empates comparten puesto', async () => {
  const run = async () => {
    const reply = vi.fn();
    await challengeCommands[1]!.run({ interaction: { guildId: 'g' }, prefix: 'd-', reply, store, t } as unknown as Context);
    return reply.mock.lastCall![0].embeds[0].data.description.split('\n');
  };
  await expect(run()).rejects.toMatchObject({ key: 'challenge.topNone', values: { challenge: '/d-reto' } });
  let message = 0;
  for (const user of ['ana', 'luis', 'luis', 'eva', 'eva', 'ana', 'ana', 'leo']) store.completeChallenge(`m${message++}`, 'g', user, 'broke');
  for (let i = 0; i < 9; i++) store.completeChallenge(`otro${i}`, 'otro', 'leo', 'broke');
  const lines = await run();
  expect(lines).toHaveLength(4);
  expect(lines[0]).toBe('🥇 <@ana> · retos: 3');
  expect(lines.slice(1, 3).sort()).toEqual(['🥈 <@eva> · retos: 2', '🥈 <@luis> · retos: 2']);
  expect(lines[3]).toBe('4. <@leo> · retos: 1');
  for (let i = 0; i < 12; i++) store.completeChallenge(`x${i}`, 'g', `persona${i}`, 'broke');
  expect(await run()).toHaveLength(10);
});
