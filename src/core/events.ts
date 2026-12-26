import type { EvidenceDef } from '../data/types';

/** Every message the gameplay systems send each other. */
export interface GameEvents {
  'evidence:collected': { evidence: EvidenceDef; first: boolean };
  'objective:completed': { id: string };
  'lab:observed': { evidenceId: string };
  'achievement:unlocked': { id: string };
  'settings:changed': undefined;
  toast: { title: string; body?: string; tone?: 'info' | 'good' | 'warn' };
}

type Handler<T> = (payload: T) => void;

class EventBus {
  private map = new Map<keyof GameEvents, Set<Handler<never>>>();

  on<K extends keyof GameEvents>(type: K, fn: Handler<GameEvents[K]>): () => void {
    let set = this.map.get(type);
    if (!set) this.map.set(type, (set = new Set()));
    set.add(fn as Handler<never>);
    return () => set.delete(fn as Handler<never>);
  }

  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void {
    this.map.get(type)?.forEach((fn) => (fn as Handler<GameEvents[K]>)(payload));
  }
}

export const bus = new EventBus();
