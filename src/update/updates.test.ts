import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createUpdates, CHECK_EVERY_MS } from './updates';

const url = (version: string) => `https://github.com/BadRom1/garage-map/releases/download/v${version}/garage-map-${version}.apk`;
const answer = (version: string) => ({ tag_name: `v${version}`, draft: false, prerelease: false, assets: [{ browser_download_url: url(version) }] });

let now: number;
beforeEach(() => void (now = 1e9));
const open = (fetchLatest: () => Promise<unknown>, version: string | null = '1.0.36') => createUpdates({ version, fetchLatest, now: () => now });

describe('recherche automatique', () => {
  it('propose une version plus récente, et prévient', async () => {
    const updates = open(async () => answer('1.0.40'));
    const listener = vi.fn();
    updates.subscribe(listener);
    await updates.checkIfDue();
    expect(updates.getStatus()).toEqual({ available: { version: '1.0.40', url: url('1.0.40') }, isHidden: false });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('ne dit rien si l’appli est à jour, ni sans connexion', async () => {
    const upToDate = open(async () => answer('1.0.36'));
    await upToDate.checkIfDue();
    const offline = open(() => Promise.reject(new Error('réseau')));
    await offline.checkIfDue();
    for (const { getStatus } of [upToDate, offline]) expect(getStatus().available).toBeNull();
  });

  it('ne recommence que de temps en temps, mais dès que possible après un échec', async () => {
    const fetchLatest = vi.fn().mockRejectedValueOnce(new Error('réseau')).mockResolvedValue(answer('1.0.36'));
    const updates = open(fetchLatest);
    await updates.checkIfDue();
    await updates.checkIfDue();
    await updates.checkIfDue();
    expect(fetchLatest).toHaveBeenCalledTimes(2);
    now += CHECK_EVERY_MS;
    await updates.checkIfDue();
    expect(fetchLatest).toHaveBeenCalledTimes(3);
  });

  it('ne pose qu’une question à la fois', async () => {
    const fetchLatest = vi.fn(async () => answer('1.0.40'));
    const updates = open(fetchLatest);
    await Promise.all([updates.checkIfDue(), updates.checkIfDue(), updates.checkNow()]);
    expect(fetchLatest).toHaveBeenCalledTimes(1);
  });

  it('ne cherche rien pour une appli compilée à la main', async () => {
    const fetchLatest = vi.fn(async () => answer('1.0.40'));
    await open(fetchLatest, '1.0.0').checkIfDue();
    expect(fetchLatest).not.toHaveBeenCalled();
  });
});

it('« Plus tard » cache cette version, pas la suivante', async () => {
  let latest = '1.0.40';
  const updates = open(async () => answer(latest));
  await updates.checkIfDue();
  updates.hide();
  expect(updates.getStatus().isHidden).toBe(true);
  await updates.checkNow();
  expect(updates.getStatus().isHidden).toBe(true);
  latest = '1.0.41';
  await updates.checkNow();
  expect(updates.getStatus()).toMatchObject({ available: { version: '1.0.41' }, isHidden: false });
});

describe('recherche demandée', () => {
  it('rend la version trouvée, ou null si l’appli est à jour', async () => {
    expect(await open(async () => answer('1.0.40')).checkNow()).toMatchObject({ version: '1.0.40' });
    expect(await open(async () => answer('1.0.36')).checkNow()).toBeNull();
  });

  it('dit pourquoi elle échoue, et garde la version déjà trouvée', async () => {
    const fetchLatest = vi.fn().mockResolvedValueOnce(answer('1.0.40')).mockRejectedValueOnce(new Error('réseau')).mockResolvedValueOnce({ message: 'limite' });
    const updates = open(fetchLatest);
    await updates.checkNow();
    await expect(updates.checkNow()).rejects.toThrow('connexion');
    await expect(updates.checkNow()).rejects.toThrow('GitHub');
    expect(updates.getStatus().available?.version).toBe('1.0.40');
  });
});
