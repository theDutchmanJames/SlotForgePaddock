'use strict';
(require('../../src/typescript-dev.cjs') as typeof import('../../src/typescript-dev.cjs')); // Development: load converted .cts files.
const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path');
const SRC = path.join(__dirname, '../../src');
const { Store }: import('../../src/store.cjs').StoreApi = require(SRC + '/store.cjs'),
  { Network }: import('../../src/network.cjs').NetworkApi = require(SRC + '/network.cjs'),
  { Club }: import('../../src/club.cjs').ClubApi = require(SRC + '/club.cjs');
/** A command from tests/stress/dealership-crash.cjs. */
type Command = { id: number; cmd: keyof typeof cmds; arg: { address: string; code: string } };
const dir = process.argv[2];
let store: import('../../types/any-tests-a.js').Store,
  net: import('../../types/any-tests-a.js').Network,
  club: InstanceType<import('../../src/club.cjs').ClubApi['Club']>;
const cmds = {
  async init() {
    fs.mkdirSync(dir, { recursive: true });
    store = new Store(path.join(dir, 'own.sqlite'));
    if (!store.data.cars.length) store.mutate('car.save', { data: { name: 'Member own car' } });
    net = new Network(store);
    club = new Club(store, net, dir);
    return { files: fs.readdirSync(dir), state: club.state, paired: !!club.device?.pair };
  },
  async connect({ address, code }: { address: string; code: string }) {
    if (club.device?.pair && club.state !== 'connected') {
      try {
        await club.connect({ address, code, name: 'Crash member' });
      } catch {
        await club.connect({ address, code, name: 'Crash member' });
      }
    } else await club.connect({ address, code, name: 'Crash member' });
    return { state: club.state, rev: club.cache.data.revision, cars: club.cache.data.cars.length };
  },
  async verify() {
    // Read every photo of the copy and reopen it from disk with all checks.
    const reopened = new Store(club.cache.file).snapshot();
    let photos = 0;
    for (const c of reopened.cars)
      for (const p of c.photos || []) if (String(p.data).startsWith('data:image/png')) photos++;
    return { ok: photos === reopened.cars.filter((c: import('../../types/domain.js').Car) => c.photos?.length).length, photos, revision: reopened.revision };
  }
};
process.on('message', async m => {
  try {
    process.send!({ id: (m as Command).id, result: await cmds[(m as Command).cmd]((m as Command).arg) });
  } catch (e) {
    process.send!({ id: (m as Command).id, error: (e as Error).stack });
  }
});
