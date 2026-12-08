declare const __BUILD__: string | undefined;

/** The short commit this build was made from, or `local`. */
export const BUILD: string = typeof __BUILD__ === 'string' ? __BUILD__ : 'local';
