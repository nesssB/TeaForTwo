import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findEntries, type GameData, keepForADay, parseGuide } from '../src/tft/guide.js';

const champion = (apiName: string, name: string, desc = '', variables: { name: string; value: (number | null)[] }[] = []) => ({
  apiName, name, cost: 2, traits: ['Rock'], squareIcon: 'TFT/Icono.png',
  ability: { name: 'Golpe', desc, variables },
  stats: { hp: 700, initialMana: 10, mana: 60, range: 1 },
});
const item = (apiName: string, name: string, extra = {}) => ({ apiName, name, desc: '', statLine: null, effects: {}, composition: [], icon: 'a.png', ...extra });

const english = {
  champions: { DA_Jax19: { name: 'Jax' }, DA_AkaliKDA19: { name: 'Akali' }, DA_Akali_TrueDamage19: { name: 'Akali' } },
  traits: {},
  items: { DA_Bow: { name: 'Recurve Bow' }, DA_Tear: { name: 'Tear' }, DA_VoidStaff: { name: 'Void Staff' }, DA_RedBuff: { name: 'Red Buff' } },
};

const read = (champions: ReturnType<typeof champion>[], items: ReturnType<typeof item>[] = [item('DA_Bow', 'Arco curvo')]) =>
  parseGuide({ setData: [{ champions: [champion('TFT1_Jax', 'Jax antiguo')] }, { champions }], items } as GameData, english, 'es');

describe('fichas', () => {
  it('convierte la descripción en texto, con los valores de 1, 2 y 3 estrellas', () => {
    const desc =
      'Inflige <magicDamage>@Damage@ (%i:scaleAP%)</magicDamage><rules>@Damage@ (%i:scaleAP%)</rules> de daño y cura un @heal*100@%.<br><br><b>Luego</b>&nbsp;@Both@ (%i:scaleAD%%i:scaleAP%), {Set19.Trait.Otro_1}@Nada@.';
    const { champions } = read([
      champion('DA_Jax19', 'Jax', desc, [
        { name: 'Damage', value: [1, 190, 285, 450, 900] },
        { name: 'Heal', value: [0, 0.07, 0.07, 0.07, 1] },
        { name: 'Both', value: [0, 1.5, 2.25, 19_496.754, 1] },
      ]),
    ]);
    expect(champions).toHaveLength(1);
    expect(champions[0]!.text).toBe('Inflige 190/285/450 (PH) de daño y cura un 7%.\n\nLuego 1,5/2,25/19496,75 (DA + PH), ?.');
    expect(champions[0]).toMatchObject({ mana: [10, 60], icon: expect.stringMatching(/\/game\/tft\/icono\.png$/) });
  });

  it('distingue a las dos Akali', () => {
    const { champions } = read([champion('DA_AkaliKDA19', 'Akali'), champion('DA_Akali_TrueDamage19', 'Akali')]);
    expect(findEntries('akali', champions).map(({ name }) => name)).toEqual(['Akali K/DA', 'Akali True Damage']);
  });

  it('pone la receta de cada objeto y lo que se hace con cada componente', () => {
    const { items } = read([champion('DA_Jax19', 'Jax')], [
      item('DA_Bow', 'Arco curvo'),
      item('DA_Tear', 'Lágrima'),
      item('DA_VoidStaff', 'Bastón del Vacío', { composition: ['DA_Bow', 'DA_Tear'], statLine: '%i:scaleAP%&nbsp;+@AP*100@% %i:scaleAS%&nbsp;+@AS*100@%', effects: { AP: 0.35, AS: 0.15 } }),
      item('DA_RedBuff', 'Mejora roja', { composition: ['DA_Bow', 'DA_Bow'] }),
      item('TFT1_Viejo', 'De otro set'),
    ]);
    expect(items).toHaveLength(4);
    expect(findEntries('void staff', items)[0]).toMatchObject({ stats: 'PH +35% · Velocidad de ataque +15%', recipe: ['Arco curvo', 'Lágrima'] });
    expect(findEntries('arco', items)[0]!.makes).toEqual([{ name: 'Bastón del Vacío', other: 'Lágrima' }, { name: 'Mejora roja', other: 'Arco curvo' }]);
  });

  it('avisa si los datos han cambiado', () => {
    expect(() => read([])).toThrow('No se reconocen los datos');
  });
});

describe('datos de cada día', () => {
  const HOUR = 60 * 60_000;
  const fetch = vi.fn();
  let time: number;
  beforeEach(() => {
    time = 0;
    fetch.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('lee una vez al día y, si falla, sigue con los de antes y reintenta en una hora', async () => {
    const get = keepForADay(fetch, () => time);
    fetch.mockResolvedValueOnce('uno');
    expect(await Promise.all([get('es'), get('es')])).toEqual(['uno', 'uno']);
    expect(fetch).toHaveBeenCalledOnce();
    time = 24 * HOUR;
    fetch.mockRejectedValueOnce(new Error('caída'));
    expect(await get('es')).toBe('uno');
    expect(await get('es')).toBe('uno');
    expect(fetch).toHaveBeenCalledTimes(2);
    time += HOUR;
    fetch.mockResolvedValueOnce('dos');
    expect(await get('es')).toBe('dos');
  });

  it('si no tenía ninguno, el siguiente intento es inmediato', async () => {
    const get = keepForADay(fetch, () => time);
    fetch.mockRejectedValueOnce(new Error('caída')).mockResolvedValueOnce('uno');
    await expect(get('es')).rejects.toThrow('caída');
    expect(await get('es')).toBe('uno');
  });
});
