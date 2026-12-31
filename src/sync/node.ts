/// <reference types="node" />
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { connect, createServer, type Socket } from 'node:net';

import type { ByteChannel, SyncCrypto, Transport } from './ports';

/** Réservé aux tests : l’appli utilise `expoCrypto.ts` et `androidTransport.ts`. */
export const nodeCrypto: SyncCrypto = {
  randomBytes: (count) => new Uint8Array(randomBytes(count)),
  async importKey(key) {
    return {
      async seal(plain, context) {
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(context);
        return new Uint8Array(Buffer.concat([iv, cipher.update(plain), cipher.final(), cipher.getAuthTag()]));
      },
      async open(sealed, context) {
        const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12), { authTagLength: 16 }).setAAD(context).setAuthTag(sealed.subarray(-16));
        return new Uint8Array(Buffer.concat([decipher.update(sealed.subarray(12, -16)), decipher.final()]));
      },
    };
  },
};

function toChannel(socket: Socket): ByteChannel {
  const chunks = socket.iterator({ destroyOnReturn: false });
  socket.on('error', () => undefined);
  return {
    async read() {
      const { value, done } = await chunks.next();
      return done ? null : new Uint8Array(value as Buffer);
    },
    write: (bytes) => new Promise((resolve, reject) => socket.write(bytes, (error) => (error ? reject(error) : resolve()))),
    // `end` avant de détruire, comme Android : ce qui est déjà écrit part quand même.
    close: () => void socket.end(() => socket.destroy()),
  };
}

export const nodeTransport: Transport = {
  async listen() {
    const arrived: Socket[] = [];
    let wake: () => void = () => {};
    const server = createServer((socket) => {
      arrived.push(socket);
      wake();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    let isClosed = false;
    return {
      host: '127.0.0.1',
      port,
      async accept() {
        while (!arrived.length && !isClosed) await new Promise<void>((resolve) => (wake = resolve));
        const socket = arrived.shift();
        // Le port distingue les appareils : dans les tests, ils ont tous la même adresse.
        return socket ? { channel: toChannel(socket), from: `${socket.remoteAddress}:${socket.remotePort}` } : null;
      },
      close() {
        isClosed = true;
        server.close();
        wake();
      },
    };
  },
  connect: (host, port) =>
    new Promise((resolve, reject) => {
      const socket = connect(port, host, () => resolve(toChannel(socket))).once('error', reject);
    }),
};
