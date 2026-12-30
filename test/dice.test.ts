import { existsSync } from 'node:fs';
import { basename } from 'node:path';
import { expect, it } from 'vitest';
import { randomRoll } from '../src/commands/dice.js';

it('salen los 21 resultados de dos dados y todos tienen su GIF', () => {
  const rolls = new Set(Array.from({ length: 2_000 }, randomRoll));
  expect([...rolls].filter((file) => !existsSync(file))).toEqual([]);
  expect(new Set([...rolls].map((file) => basename(file))).size).toBe(21);
});
