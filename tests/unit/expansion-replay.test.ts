import { expect, it } from 'vitest';
import { encodePayload, readHash, type ReplayPayload } from '../../src/ui/logic/replay-link.ts';

const legacy: ReplayPayload = { v: '0.23.0', seed: 'test-old-replay', era: { kind: 'past', year: 1980 }, pace: 30, actions: [{ t: 'life', age: 18, key: 'auto', value: 'on' }] };

it('reads v0.23 recordings in the v0.24 player while isolating v0.24-only actions', async () => {
  const hash = '#r=' + await encodePayload(legacy);
  expect(await readHash(hash, '0.24.0')).toEqual({ ok: true, p: legacy });
  const expanded: ReplayPayload = { ...legacy, v: '0.24.0', actions: [
    ...legacy.actions, { t: 'life', age: 24, key: 'autoPlan', value: 'on' },
    { t: 'buyRental', age: 40, term: 30, management: 'agent' },
  ] };
  const h = '#r=' + await encodePayload(expanded);
  expect(await readHash(h, '0.24.0')).toEqual({ ok: true, p: expanded });
  expect(await readHash(h, '0.23.0')).toMatchObject({ ok: false, reason: 'version' });
  const mislabeled = '#r=' + await encodePayload({ ...expanded, v: legacy.v });
  expect(await readHash(mislabeled, '0.24.0')).toMatchObject({ ok: false, reason: 'version' });
});
