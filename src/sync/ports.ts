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
