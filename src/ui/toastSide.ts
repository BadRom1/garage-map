/** Écrans dont le bouton principal est collé en bas (composant `Footer`). */
const WITH_FOOTER = ['/ajouter', '/ajouter-ici', '/meuble/formulaire', '/meuble/tracer', '/projet/formulaire', '/projet/etape', '/projet/besoin'];

/** Le message ne doit cacher ni le champ en cours de saisie, ni le bouton : en haut, il ne couvre que l’en-tête. */
export const toastSide = (pathname: string, isKeyboardOpen: boolean): 'top' | 'bottom' =>
  isKeyboardOpen || WITH_FOOTER.includes(pathname) ? 'top' : 'bottom';
