import { SaveSystem } from '../src/systems/save';

export function memoryStore(limit = Infinity) {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (v.length > limit) throw new DOMException('full', 'QuotaExceededError');
      map.set(k, v);
    },
    removeItem: (k: string) => void map.delete(k),
  };
}

export const newSave = () => {
  const store = memoryStore();
  return { store, saves: new SaveSystem(store) };
};
