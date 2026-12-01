'use strict';
import type { StoreInstance } from '../types/any-src-services.js';
const path: typeof import('node:path') = require('node:path');
// Desktop-only metadata for the already opened, identity-checked main Store.
// Do not resolve/bootstrap another library, inspect peers, or hydrate records.
function libraryStatus(store: StoreInstance, root: string) {
  return {
    shared: !!root,
    databaseId: store.data.id,
    name: store.data.settings.name,
    file: store.file || '',
    folder: store.file ? path.dirname(store.file) : '',
    registrationFolder: root || ''
  };
}
const api = { libraryStatus };
module.exports = api;
export type LibraryStatus = typeof api;
