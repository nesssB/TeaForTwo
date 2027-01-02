import type { Interaction, Message, SendableChannels } from 'discord.js';
import { beforeEach, expect, it, vi } from 'vitest';
import { handleMusicButton } from '../src/commands/musicButtons.js';
import { Store } from '../src/db/store.js';
import { translator } from '../src/i18n/index.js';
import { NowPlayingCards } from '../src/music/cards.js';
import type { Music } from '../src/music/music.js';
import { MUSIC_BUTTONS, musicButtons, shortTitle, trackEmbed } from '../src/ui.js';

const player = { voiceChannelId: 'v', paused: false, repeatMode: 'off', queue: { current: {}, tracks: [{}, {}] }, skip: vi.fn(), pause: vi.fn(), resume: vi.fn(), destroy: vi.fn() };
const shuffle = vi.fn();
const previous = vi.fn();
const hasPrevious = vi.fn();
const repeat = vi.fn(async (_player: unknown, mode: string) => void (player.repeatMode = mode));
const edit = vi.fn();
let cards: NowPlayingCards;

beforeEach(async () => {
  vi.clearAllMocks();
  player.paused = false;
  player.queue.tracks = [{}, {}];
  shuffle.mockResolvedValue(2);
  hasPrevious.mockReturnValue(true);
  edit.mockResolvedValue(undefined);
  cards = new NowPlayingCards();
  cards.show('g', channel('card'), () => ({}));
  await cards.flush();
});

function channel(id: string) {
  return { send: vi.fn().mockResolvedValue({ id, edit } as unknown as Message) } as unknown as SendableChannels;
}

async function press(customId: string, { voice = 'v', messageId = 'card' } = {}) {
  const interaction = {
    isButton: () => true,
    inCachedGuild: () => true,
    customId,
    guildId: 'g',
    member: { voice: { channel: voice ? { id: voice } : null } },
    message: { id: messageId },
    update: vi.fn().mockResolvedValue(undefined),
    deferUpdate: vi.fn().mockResolvedValue(undefined),
    reply: vi.fn().mockResolvedValue(undefined),
    followUp: vi.fn().mockResolvedValue(undefined),
  };
  const music = { cards, player: () => player, shuffle, repeat, previous, hasPrevious } as unknown as Music;
  await handleMusicButton(interaction as unknown as Interaction, { store: new Store(':memory:'), music });
  return interaction;
}

it('pausa y sigue con el mismo botón', async () => {
  await press(MUSIC_BUTTONS.toggle);
  expect(player.pause).toHaveBeenCalledOnce();
  player.paused = true;
  await press(MUSIC_BUTTONS.toggle);
  expect(player.resume).toHaveBeenCalledOnce();
});

it('mezcla la cola, o avisa si no hay bastantes canciones', async () => {
  const { reply } = await press(MUSIC_BUTTONS.shuffle);
  expect(shuffle).toHaveBeenCalledExactlyOnceWith(player);
  expect(reply).toHaveBeenCalledWith({ content: 'He mezclado las 2 canciones que esperan.', flags: 64 });
  player.queue.tracks = [{}];
  expect((await press(MUSIC_BUTTONS.shuffle)).reply).toHaveBeenCalledWith({ content: expect.stringContaining('al menos dos'), flags: 64 });
  expect(shuffle).toHaveBeenCalledOnce();
});

it('repetir va pasando por la canción, la cola y nada', async () => {
  for (const mode of ['track', 'queue', 'off']) {
    await press(MUSIC_BUTTONS.repeat);
    expect(player.repeatMode).toBe(mode);
  }
});

it('dos pulsaciones seguidas en saltar solo saltan una canción', async () => {
  await Promise.all([press(MUSIC_BUTTONS.skip), press(MUSIC_BUTTONS.skip)]);
  expect(player.skip).toHaveBeenCalledExactlyOnceWith(0, false);
});

it('anterior vuelve una sola canción aunque se pulse dos veces, y avisa si no hay', async () => {
  await Promise.all([press(MUSIC_BUTTONS.previous), press(MUSIC_BUTTONS.previous)]);
  expect(previous).toHaveBeenCalledExactlyOnceWith(player);
  cards.show('g', channel('card'), () => ({}));
  await cards.flush();
  hasPrevious.mockReturnValue(false);
  expect((await press(MUSIC_BUTTONS.previous)).reply).toHaveBeenCalledWith({ content: 'No hay ninguna canción anterior.', flags: 64 });
  expect(cards.has('g')).toBe(true);
});

it('parar quita la música y los botones, y lo dice una sola vez', async () => {
  const [{ update, followUp }, second] = await Promise.all([press(MUSIC_BUTTONS.stop), press(MUSIC_BUTTONS.stop)]);
  expect(player.destroy).toHaveBeenCalledOnce();
  expect(update).toHaveBeenCalledWith({ components: [] });
  expect(followUp).toHaveBeenCalledExactlyOnceWith('Listo, he quitado la música.');
  expect(second.followUp).not.toHaveBeenCalled();
});

it('parar desde otro canal de voz no quita la música', async () => {
  const { reply } = await press(MUSIC_BUTTONS.stop, { voice: 'otro' });
  expect(reply).toHaveBeenCalledWith({ content: expect.stringContaining('mi mismo canal'), flags: 64 });
  expect(player.destroy).not.toHaveBeenCalled();
});

it.each([['', 'Entra primero'], ['otro', 'mi mismo canal']])('desde el canal "%s" avisa solo a quien pulsa', async (voice, text) => {
  const { reply } = await press(MUSIC_BUTTONS.skip, { voice });
  expect(reply).toHaveBeenCalledWith({ content: expect.stringContaining(text), flags: 64 });
  expect(player.skip).not.toHaveBeenCalled();
});

it('una tarjeta antigua pierde los botones y no cambia la música', async () => {
  const { update } = await press(MUSIC_BUTTONS.skip, { messageId: 'vieja' });
  expect(update).toHaveBeenCalledWith({ components: [] });
  expect(player.skip).not.toHaveBeenCalled();
});

it('ignora botones que no son de música', async () => {
  const { update, deferUpdate, reply } = await press('otra:cosa');
  for (const call of [update, deferUpdate, reply]) expect(call).not.toHaveBeenCalled();
});

it('al salir otra tarjeta, la anterior pierde los botones', async () => {
  cards.show('g', channel('nueva'), () => ({}));
  await cards.flush();
  expect(edit).toHaveBeenCalledExactlyOnceWith({ components: [] });
  expect(cards.isCurrent('g', 'nueva')).toBe(true);
});

it('la tarjeta enseña la siguiente canción y si está en pausa', () => {
  const t = translator('es');
  const track = { title: 'Una', author: 'A', duration: 61_000, isStream: false } as Parameters<typeof trackEmbed>[1];
  expect(trackEmbed(t, track, { next: 'Otra' }).toJSON()).toMatchObject({ author: { name: 'Suena ahora' }, fields: [{ value: 'Otra' }] });
  expect(trackEmbed(t, track, { paused: true }).toJSON()).toMatchObject({ author: { name: 'En pausa' }, fields: [{ value: 'No hay más canciones' }] });
  const buttons = musicButtons(t, { paused: true, hasPrevious: false, canShuffle: false, repeat: 'track' }).map((row) => row.toJSON().components);
  expect(buttons).toMatchObject([[{ label: 'Anterior', disabled: true }, { label: 'Seguir' }, { label: 'Saltar' }], [{ label: 'Mezclar', disabled: true }, { label: 'Repetir', emoji: { name: '🔂' } }, { label: 'Parar' }]]);
  expect(trackEmbed(t, track, { labels: ['Radio', 'Repitiendo la cola'] }).toJSON().author?.name).toBe('Suena ahora · Radio · Repitiendo la cola');
});

it('un título no puede colar un enlace disfrazado', () => {
  expect(shortTitle('[Regalo](https://malo.example) <@1> *a*')).toBe('\\[Regalo](https://malo.example) \\<@1> \\*a\\*');
});
