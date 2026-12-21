// Browsers already have localStorage; skip expo-sqlite's wasm build on web.
export const authStorage = typeof window === 'undefined' ? undefined : window.localStorage;
