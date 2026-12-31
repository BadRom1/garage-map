/** Les caractères de contrôle (saut de ligne collé, NUL où SQLite coupe le texte) deviennent des espaces. */
export const cleanText = (text: string): string => text.replace(/\p{Cc}+/gu, ' ').trim();

/** « clé de 12 » devient « Clé de 12 ». */
export function cleanName(name: string): string {
  const text = cleanText(name);
  return text.charAt(0).toUpperCase() + text.slice(1);
}
