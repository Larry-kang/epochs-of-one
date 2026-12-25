import { describe, expect, it, vi } from 'vitest';
import { createWakeLock, parseWakeMode, wantedWakeLock } from '../../src/ui/logic/wake-lock.ts';
function sentinel() {
  let released = false;
  let onRelease: (() => void) | undefined;
  return {
    get released() { return released; },
    addEventListener(_event: 'release', fn: () => void) { onRelease = fn; },
    release: vi.fn(async () => { released = true; onRelease?.(); }),
    revoke() { released = true; onRelease?.(); },
  };
}
const settled = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
describe('screen wake lock', () => {
  it('defaults to auto, and respects explicit on/off and life boundaries', () => {
    expect(parseWakeMode(null)).toBe('auto');
    expect(parseWakeMode('junk')).toBe('auto');
    expect(wantedWakeLock('auto', true, false)).toBe(false);
    expect(wantedWakeLock('auto', true, true)).toBe(true);
    expect(wantedWakeLock('on', true, false)).toBe(true);
    expect(wantedWakeLock('off', true, true)).toBe(false);
    expect(wantedWakeLock('on', false, true)).toBe(false);
  });
  it('reports actual acquisition and releases when hidden; restores when visible', async () => {
    const a = sentinel(), b = sentinel();
    const request = vi.fn().mockResolvedValueOnce(a).mockResolvedValueOnce(b);
    const lock = createWakeLock(request, () => undefined);
    lock.update(true, true); await settled();
    expect(lock.status()).toBe('active');
    lock.update(true, false); await settled();
    expect(a.release).toHaveBeenCalledOnce();
    expect(lock.status()).toBe('idle');
    lock.update(true, true); await settled();
    expect(request).toHaveBeenCalledTimes(2);
    expect(lock.status()).toBe('active');
    lock.update(false, true); await settled();
    expect(b.release).toHaveBeenCalledOnce();
  });
  it('releases late grants, then acquires at most one fresh handle if visible again', async () => {
    const a = sentinel(), b = sentinel();
    let resolve!: (value: typeof a) => void;
    const pending = new Promise<typeof a>((r) => { resolve = r; });
    const request = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(b);
    const lock = createWakeLock(request, () => undefined);
    lock.update(true, true);
    lock.update(true, false);
    lock.update(true, true);
    resolve(a); await settled(); await settled();
    expect(a.release).toHaveBeenCalledOnce();
    expect(lock.status()).toBe('active');
    expect(request).toHaveBeenCalledTimes(2);
    lock.update(true, true); await settled();
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('does not spin on platform refusal or revocation; retries on a new wanted/visible edge', async () => {
    const a = sentinel();
    const request = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValueOnce(a);
    const lock = createWakeLock(request, () => undefined);
    lock.update(true, true); await settled();
    expect(lock.status()).toBe('unavailable');
    lock.update(true, true); await settled();
    expect(request).toHaveBeenCalledOnce();
    lock.update(true, false); lock.update(true, true); await settled();
    expect(lock.status()).toBe('active');
    a.revoke(); expect(lock.status()).toBe('unavailable');
    lock.update(true, true); await settled();
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('handles unsupported and immediate-release APIs', async () => {
    const unsupported = createWakeLock(undefined, () => undefined);
    unsupported.update(true, true);
    expect(unsupported.status()).toBe('unsupported');
    const a = sentinel(); a.revoke();
    const lock = createWakeLock(async () => a, () => undefined);
    lock.update(true, true); await settled();
    expect(lock.status()).toBe('unavailable');
  });
});