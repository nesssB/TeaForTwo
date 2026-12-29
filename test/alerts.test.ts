import type { Client, EmbedBuilder } from 'discord.js';
import { beforeEach, expect, it, vi } from 'vitest';
import { Alerts, sendToOwner } from '../src/alerts.js';

const HOUR = 60 * 60_000;
const send = vi.fn(async (_embed: EmbedBuilder) => {});
let time: number;
let alerts: Alerts;

beforeEach(() => {
  time = 1_000 * HOUR;
  send.mockReset().mockResolvedValue(undefined);
  alerts = new Alerts(send, () => time);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const sent = () => send.mock.calls.map(([embed]) => embed.toJSON());
const failTimes = async (count: number) => {
  for (let i = 0; i < count; i++) await alerts.fail('youtube', new Error('Requiere `login`', { cause: '403\n\tat com.ejemplo.Clase(Clase.java:1)' }));
};

it('avisa una vez tras varios fallos seguidos, y otra al arreglarse', async () => {
  await failTimes(2);
  await alerts.ok('youtube');
  await failTimes(2);
  expect(send).not.toHaveBeenCalled();
  await failTimes(5);
  expect(sent()).toHaveLength(1);
  expect(sent()[0]).toMatchObject({ title: 'Algo se ha roto: la música de YouTube', fields: [{ value: "```\nRequiere 'login'\n403\n```" }] });
  expect(sent()[0]!.description).toContain('docker compose pull yt-cipher');
  await alerts.ok('youtube');
  await alerts.ok('youtube');
  expect(sent().slice(1)).toMatchObject([{ title: 'Vuelve a funcionar: la música de YouTube' }]);
});

it('si va y viene, no repite el aviso hasta pasadas 12 horas', async () => {
  await failTimes(3);
  await alerts.ok('youtube');
  await failTimes(3);
  await alerts.ok('youtube');
  expect(send).toHaveBeenCalledTimes(2);
  time += 12 * HOUR;
  await failTimes(3);
  expect(send).toHaveBeenCalledTimes(3);
});

it('si no se puede enviar, lo intenta con el siguiente fallo', async () => {
  send.mockRejectedValueOnce(new Error('mensajes privados cerrados'));
  await failTimes(3);
  await failTimes(1);
  expect(send).toHaveBeenCalledTimes(2);
  await failTimes(1);
  expect(send).toHaveBeenCalledTimes(2);
});

it('vigila una función sin cambiar lo que devuelve ni sus errores', async () => {
  const run = vi.fn(async (locale: string) => locale);
  const watched = alerts.watch('comps', run);
  expect(await watched('es')).toBe('es');
  run.mockRejectedValue(new Error('caída'));
  for (let i = 0; i < 2; i++) await expect(watched('es')).rejects.toThrow('caída');
  expect(sent()).toMatchObject([{ title: 'Algo se ha roto: la lista de composiciones de TFTactics' }]);
});

it('escribe a quien creó la aplicación', async () => {
  const users = { send: vi.fn() };
  const client = (owner: unknown) => ({ users, application: { fetch: async () => ({ owner }) } }) as unknown as Client<true>;
  await sendToOwner(client({ id: '9' }), {} as EmbedBuilder);
  expect(users.send).toHaveBeenCalledExactlyOnceWith('9', { embeds: [{}] });
  await expect(sendToOwner(client(null), {} as EmbedBuilder)).rejects.toThrow();
});
