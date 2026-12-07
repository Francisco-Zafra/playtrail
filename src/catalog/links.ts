/** Enlaces externos a la ficha de un juego. */
export const steamStoreUrl = (appId: string) => `https://store.steampowered.com/app/${encodeURIComponent(appId)}/`;
export const rawgGameUrl = (slug: string) => `https://rawg.io/games/${encodeURIComponent(slug)}`;
export const igdbGameUrl = (slug: string) => `https://www.igdb.com/games/${encodeURIComponent(slug)}`;
