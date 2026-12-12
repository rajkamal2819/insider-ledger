import { describe, expect, it } from 'vitest';
import { historyIntact } from '../src/setup/settingsLog';
import { buildChain } from './ledger/helpers';

describe('settings history', () => {
  it('is intact when nothing has been recorded yet, so a fresh install never reports tampering', () => {
    expect(historyIntact([])).toBe(true);
  });
  it('fails when an entry is edited after the fact', async () => {
    const chain = await buildChain('settings-log', 3);
    expect(historyIntact(chain)).toBe(true);
    chain[1] = { ...chain[1], actor: 'someone-else' };
    expect(historyIntact(chain)).toBe(false);
  });
});
