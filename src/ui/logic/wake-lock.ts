export type WakeMode = 'auto' | 'on' | 'off';
export type WakeStatus = 'idle' | 'requesting' | 'active' | 'unsupported' | 'unavailable';
type Sentinel = Pick<WakeLockSentinel, 'released' | 'release'> & { addEventListener(type: 'release', listener: () => void): void };
type Request = () => Promise<Sentinel>;

export function parseWakeMode(value: string | null): WakeMode {
  return value === 'on' || value === 'off' ? value : 'auto';
}
export function wantedWakeLock(mode: WakeMode, inLife: boolean, automaticRunning: boolean): boolean {
  return inLife && (mode === 'on' || (mode === 'auto' && automaticRunning));
}

/** One controller per document. Reconciliation is edge-triggered to avoid repeated
 * requests if the OS refuses/revokes a lock (low battery, power saving, etc.). */
export function createWakeLock(request: Request | undefined, onStatus: (state: WakeStatus) => void) {
  let desired = false, generation = 0, pending = false;
  let current: Sentinel | undefined;
  let state: WakeStatus = request ? 'idle' : 'unsupported';
  const emit = (next: WakeStatus) => {
    if (state !== next) { state = next; onStatus(next); }
  };
  const release = (lock: Sentinel) => { void lock.release().catch(() => undefined); };
  const acquire = async () => {
    if (!request || !desired || current || pending) return;
    pending = true;
    const token = generation;
    emit('requesting');
    try {
      const lock = await request();
      if (!desired || token !== generation) {
        release(lock);
      } else if (lock.released) {
        emit('unavailable');
      } else {
        current = lock;
        lock.addEventListener('release', () => {
          if (current !== lock) return;
          current = undefined;
          emit(desired ? 'unavailable' : 'idle');
        });
        emit('active');
      }
    } catch {
      if (desired && token === generation) emit('unavailable');
    } finally {
      pending = false;
      if (desired && token !== generation) void acquire();
    }
  };
  return {
    status: () => state,
    update(wanted: boolean, visible: boolean): void {
      const next = wanted && visible;
      if (desired === next) return;
      desired = next;
      generation++;
      if (!request) return;
      if (!desired) {
        const lock = current;
        current = undefined;
        emit('idle');
        if (lock) release(lock);
      } else {
        emit('requesting');
        void acquire();
      }
    },
  };
}