// "><(((º> sabusabu <º)))><"
/** Schermo senza mouse (telefono, tablet): niente Ctrl+clic né trascinamento dei file. */
export const soloTocco = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
