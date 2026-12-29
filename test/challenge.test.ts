import type { Interaction } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { challengeCommand, handleChallengeButton } from '../src/commands/challenge.js';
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

async function press(customId: string, userId: string, messageId = 'm1') {
  const interaction = {
    isButton: () => true, inCachedGuild: () => true, customId, guildId: 'g', user: { id: userId }, message: { id: messageId },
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
    await challengeCommand.run({ comps: { tftactics: source }, interaction, reply, store, settings: { locale: 'es' }, t } as unknown as Context);
    const answer = reply.mock.lastCall![0];
    expect(answer.embeds.map(({ data }: { data: { title: string } }) => data.title)).toEqual(['Reto para Ana', 'Una (tier A)']);
    const { custom_id: id } = answer.components[0].toJSON().components[0];

    const other = await press(id, 'luis');
    expect(other.reply).toHaveBeenCalledWith({ content: expect.stringContaining('Este reto es de <@ana>'), flags: 64 });
    expect(other.update).not.toHaveBeenCalled();

    expect((await press(id, 'ana')).update).toHaveBeenCalledWith({ content: expect.stringContaining('su primer reto'), components: [] });
    // Dos pulsaciones en el mismo mensaje cuentan una vez.
    expect((await press(id, 'ana')).update).toHaveBeenCalledWith({ content: expect.stringContaining('su primer reto'), components: [] });
    expect((await press(id, 'ana', 'm2')).update).toHaveBeenCalledWith({ content: expect.stringContaining('Ya lleva 2'), components: [] });
  });

  it('no toca otros botones', async () => {
    const { reply, update } = await press('music:skip', 'ana');
    expect(reply).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
});
