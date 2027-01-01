/** Des octets dans l’ordre, sans découpage garanti. */
export interface ByteChannel {
  /** Ce qui est arrivé, 64 Ko au plus ; null si l’autre a fermé. Rien n’est lu d’avance : un émetteur trop bavard attend. */
  read(): Promise<Uint8Array | null>;
  write(bytes: Uint8Array): Promise<void>;
  /** Les lectures et écritures en cours échouent. */
  close(): void;
}

export interface ByteServer {
  host: string;
  port: number;
  /** Le prochain téléphone qui se connecte, et son adresse ; null une fois l’écoute fermée. */
  accept(): Promise<{ channel: ByteChannel; from: string } | null>;
  close(): void;
}

export interface Transport {
  listen(): Promise<ByteServer>;
  connect(host: string, port: number): Promise<ByteChannel>;
}

/** Présence sur le réseau local. N’importe qui peut annoncer n’importe quoi : un nom ne prouve rien. */
export interface Discovery {
  /** Annonce ce nom jusqu’à l’appel de la fonction renvoyée. */
  announce(name: string, port: number, onFailed: () => void): () => void;
  /** Cherche les noms annoncés par l’appli, sur n’importe quel appareil, jusqu’à l’appel de la fonction renvoyée. */
  browse(on: { found(name: string): void; lost(name: string): void; failed(): void }): () => void;
  /** Prévient quand l’adresse de ce téléphone sur le Wi-Fi change, apparaît ou disparaît. */
  watchWifi(onChange: () => void): () => void;
}

export interface Clock {
  now(): number;
  /** Renvoie de quoi annuler. */
  after(ms: number, work: () => void): () => void;
}

/** AES-256-GCM. `context` est authentifié sans être transmis. */
export interface Sealer {
  seal(plain: Uint8Array, context: Uint8Array): Promise<Uint8Array>;
  /** Échoue si un seul octet diffère. */
  open(sealed: Uint8Array, context: Uint8Array): Promise<Uint8Array>;
}

export interface SyncCrypto {
  randomBytes(count: number): Uint8Array;
  importKey(key: Uint8Array): Promise<Sealer>;
}
