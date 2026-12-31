// Bot keys go straight to the computer's own password store and can't be read back from here. The Rust side
// puts a key in a request itself, wherever a header says {{key}}, and only for the address it was saved with.
let store = { save: async () => {}, remove: async () => {} };
export const connect = (s) => { store = s; };
export const save = (name, origin, key) => store.save(name, origin, key);
export const remove = (name) => store.remove(name);
