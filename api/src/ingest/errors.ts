// Erreur de lecture d'un document reçu, quel que soit son format.
// Le message est destiné au client de l'API ; le code permet de réagir sans lire le message.

export type ReadErrorCode = "chiffre" | "corrompu" | "trop_de_pages" | "delai_depasse" | "trop_lourd";

export class ReadError extends Error {
  constructor(
    message: string,
    readonly code: ReadErrorCode,
  ) {
    super(message);
    this.name = "ReadError";
  }
}
