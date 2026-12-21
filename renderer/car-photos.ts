'use strict';
// The photographs on a car's page: the main one and the others, which can take its place or be removed.
type CarPhotoCar = import('../types/domain.js').Car;
function renderCarPhotos(c: CarPhotoCar) {
  const others = c.photos || [],
    card = (image: string, name: string, main: boolean, actions: string) =>
      `<div class="panel ${main ? 'is-main-photo' : ''}">${image}<p>${esc(name)}</p>${local() ? `<div class="actions">${actions}</div>` : ''}</div>`;
  return `<div class="page-head"><div><h2>Car photographs</h2><p class="muted">The main photograph is the one on cards and in the showroom. All photos are stored with your collection and included in complete backups.</p></div>${local() ? btn('Add photo', 'add-photo', 'primary', c.id) : ''}</div><div class="photo-grid">${
    c.picture
      ? card(photo(c), 'Main photograph', true, btn('Replace', 'main-photo', 'small', c.id) + btn('Remove…', 'delete-main-photo', 'small ghost', c.id))
      : ''
  }${others
    .map(p =>
      card(
        `<img src="${esc(p.data)}" alt="${esc(p.name)}">`,
        p.name,
        false,
        btn('Make main', 'make-main-photo', 'small', p.id) + btn('Remove…', 'delete-photo', 'small ghost', p.id)
      )
    )
    .join('')}</div>${
    !c.picture && !others.length
      ? `<div class="compact-photo-empty">${empty('Add a photograph', 'Use a PNG, JPEG or WebP image of the car or its components.', local() ? btn('Choose main photo', 'main-photo', 'primary', c.id) : '')}</div>`
      : ''
  }`;
}
/** Saves the photographs. A photo that changes places keeps its framing: `moves` is [old key, new key]. */
async function saveCarPhotos(c: CarPhotoCar, data: { picture?: string; photos?: unknown[] }, moves: [string, string][] = []) {
  const framing = moves.flatMap(([from, to]) => {
    const f = db.planning.focus.find((f: PlanPhotoFocus) => f.carId === c.id && f.photoKey === from);
    return f ? [{ carId: c.id, photoKey: to, x: f.x, y: f.y }] : [];
  });
  await change('car.save', { id: c.id, revision: c.revision, data });
  for (const f of framing) await change('planning.focus', { revision: db.revision, ...f });
}
/** How a photograph's framing is stored (photoKey() in enhancements.ts). */
const carPhotoKey = (id: string) => (id === 'main' ? 'photo:main' : id);
/** The chosen photo becomes the main one; the main one takes its place among the others. */
async function makeMainPhoto(id: string) {
  const c = car()!,
    chosen = c.photos.find(p => p.id === id);
  if (!chosen) throw Error('This photo is no longer there. Reopen the page.');
  const old = c.picture ? { id: crypto.randomUUID() as string, name: 'Earlier main photo', data: c.picture } : null;
  await saveCarPhotos(
    c,
    { picture: chosen.data, photos: c.photos.flatMap(p => (p.id === id ? (old ? [old] : []) : [p])) },
    [[carPhotoKey(id), 'main'], ...(old ? [['main', old.id] as [string, string]] : [])]
  );
  toast('Main photo changed.');
}
/** Asks first: a removed photo is gone. The next photo takes over from a removed main one. */
function removeCarPhoto(id: string | null) {
  const c = car()!,
    chosen = id === null ? null : c.photos.find(p => p.id === id),
    next = c.photos[0];
  if (id !== null && !chosen) return toast('This photo is no longer there. Reopen the page.', true);
  modal(
    id === null ? 'Remove the main photo?' : 'Remove this photo?',
    `<div class="photo-remove"><img src="${esc(chosen ? chosen.data : c.picture)}" alt=""><p>${
      id !== null
        ? `${esc(chosen!.name)} is removed from ${esc(c.name)}.`
        : next
          ? `${esc(next.name)} becomes the main photo of ${esc(c.name)}.`
          : `${esc(c.name)} has no other photo, so its card shows an empty place.`
    } You cannot undo this.</p></div>`,
    async () => {
      if (id !== null) await saveCarPhotos(c, { photos: c.photos.filter(p => p.id !== id) });
      else await saveCarPhotos(c, { picture: next?.data || '', photos: c.photos.slice(1) }, next ? [[carPhotoKey(next.id), 'main']] : []);
      toast('Photo removed.');
    },
    'Remove photo'
  );
}
