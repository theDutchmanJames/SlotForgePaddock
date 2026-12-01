'use strict';
import type { StoreInstance } from '../types/any-src-services.js';
const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path'),
  { randomUUID }: typeof import('node:crypto') = require('node:crypto');
async function reset(
  {
    store,
    club,
    network,
    backupJobs,
    protectedFiles = []
  }: {
    store: StoreInstance;
    club: InstanceType<import('./club.cjs').ClubApi['Club']>;
    network: InstanceType<import('./network.cjs').NetworkApi['Network']>;
    backupJobs: Pick<InstanceType<import('./backup-jobs.cjs').BackupJobsApi['BackupJobs']>, 'run'>;
    protectedFiles?: string[];
  },
  // The reset request from the interface: the collection it was reviewed for, and the typed confirmation.
  p: { databaseId: string; revision: number; confirmation: string }
) {
  const guard = () => {
    if (club.store !== store || club.active || store.data.club?.replica || (store.data.club && !club.coordinator))
      throw Error('Reset is only available on the personal or authoritative dealership computer.');
    if (p.databaseId !== store.data.id || p.revision !== store.data.revision)
      throw Error('The collection changed. Review the reset again.');
    if (p.confirmation !== 'RESET') throw Error('Type RESET to confirm.');
    if (network.sending || club.sending || club.busy) throw Error('Wait for the current transfer to finish.');
  };
  guard();
  store.assertIdle();
  const folder = path.join(path.dirname(store.file!), 'recovery-backups');
  fs.mkdirSync(folder, { recursive: true });
  const recovery = path.join(folder, 'before-reset-' + Date.now() + '-' + randomUUID() + '.sfpbackup');
  await store.exclusiveFileOperation(() => {
    guard();
    if (!store.expectedIdentity) store.persist(store.data);
    return backupJobs.run('export', store.file!, recovery, { expectedIdentity: store.expectedIdentity, protectedFiles });
  });
  guard();
  await network.stop();
  guard();
  const fresh = require('./store.cjs').initial();
  const data = await store.restoreAsync(fresh, p.revision, guard);
  network.disconnect();
  network.discardSubmission();
  return { data, recovery };
}
const api = { reset };
module.exports = api;
export type CollectionReset = typeof api;
