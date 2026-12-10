// Photo-mode filter cycle. Pure logic: the engine-side options live in src/photo-mode.js.

export function createFilterCycle(ids) {
  let index = -1; // -1 = no filter
  return {
    get current() {
      return index < 0 ? null : ids[index];
    },
    get index() {
      return index;
    },
    next() {
      index += 1;
      if (index >= ids.length) index = -1;
      return this.current;
    },
    reset() {
      index = -1;
      return null;
    },
  };
}
