// Deliberately memory-only: no storage API, IndexedDB, or capture library.
export class Sessions {
  // `dispose` releases resources (object URLs, canvases) of entries that are dropped rather than taken.
  constructor(ttl = 60000, now = () => Date.now(), dispose = () => {}) {
    this.items = new Map();
    this.ttl = ttl;
    this.now = now;
    this.dispose = dispose;
  }
  put(id, value, owner = null) {
    this.sweep();
    this.items.set(id, { value, owner, expires: this.now() + this.ttl });
  }
  bind(id, owner) { const item = this.items.get(id); if (item) item.owner = owner; }
  take(id, owner) {
    this.sweep();
    const item = this.items.get(id);
    if (!item || (item.owner !== null && item.owner !== owner)) throw new Error("This capture has expired. Take a new screenshot from the extension.");
    this.items.delete(id);
    return item.value;
  }
  delete(id) { const item = this.items.get(id); if (item) { this.items.delete(id); this.dispose(item.value); } }
  removeOwner(owner) { for (const [id, item] of this.items) if (item.owner === owner) this.delete(id); }
  sweep() { for (const [id, item] of this.items) if (item.expires <= this.now()) this.delete(id); }
}
