export type Queue = <T>(work: () => Promise<T>) => Promise<T>;

/** Exécute les travaux l’un après l’autre ; un échec n’arrête pas les suivants. */
export function createQueue(): Queue {
  let tail: Promise<unknown> = Promise.resolve();
  return (work) => {
    const result = tail.then(work);
    tail = result.catch(() => undefined);
    return result;
  };
}
