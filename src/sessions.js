// @ts-check
// Deliberately memory-only: no storage API, IndexedDB, or capture library.
/** @template T */
export class Sessions {
  // `dispose` releases resources (object URLs, canvases) of entries that are dropped rather than taken.
  /** @param {(value: T) => void} dispose */
  constructor(ttl = 60000, now = () => Date.now(), dispose = () => {}) {
    /** @type {Map<string, {value: T, owner: number | null, expires: number, timer: ReturnType<typeof setTimeout>}>} */
    this.items = new Map();
    this.ttl = ttl;
    this.now = now;
    this.dispose = dispose;
  }
  /** @param {string} id @param {T} value @param {number | null} owner */
  put(id, value, owner = null) {
    this.delete(id);
    const timer = setTimeout(() => this.delete(id), this.ttl);
    this.items.set(id, { value, owner, timer, expires: this.now() + this.ttl });
  }
  /** @param {string} id @param {number} owner */
  bind(id, owner) { const item = this.items.get(id); if (item) item.owner = owner; }
  /** @param {string} id @param {number} [owner] */
  take(id, owner) {
    const item = this.items.get(id);
    if (!item || item.expires <= this.now() || (item.owner !== null && item.owner !== owner)) {
      throw new Error("This capture has expired. Take a new screenshot from the extension.");
    }
    clearTimeout(item.timer);
    this.items.delete(id);
    return item.value;
  }
  /** @param {string} id */
  delete(id) {
    const item = this.items.get(id);
    if (!item) return;
    clearTimeout(item.timer);
    this.items.delete(id);
    this.dispose(item.value);
  }
  /** @param {number} owner */
  removeOwner(owner) { for (const [id, item] of this.items) if (item.owner === owner) this.delete(id); }
}
