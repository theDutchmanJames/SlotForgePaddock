'use strict';
/** What /api/session and /api/info answer. */
interface PortalSession {
  token: string;
  collectionName: string;
  databaseId: string;
  recoveryId: string;
}
/** A car as /api/car-list lists it (existing.ts). */
interface PortalCar {
  id: string;
  revision: number;
  name: string;
  maker?: string;
  model?: string;
  reference?: string;
  hasPicture?: boolean;
  remaining?: number;
}
/** An upload kept in session storage until Paddock confirms it: a new car, or photos for an existing car. */
interface PortalCarUpload {
  kind?: undefined;
  id: string;
  databaseId: string;
  recoveryId: string;
  manufacturer: string;
  model: string;
  reference: string;
}
interface PortalPhotoUpload {
  kind: 'photos';
  id: string;
  databaseId: string;
  recoveryId: string;
  car: PortalCar;
  names: string[];
}
type PortalPending = PortalCarUpload | PortalPhotoUpload;
/** A failed request: the server's error with its code and HTTP status. */
type PortalError = Error & { code?: string; status?: number };
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null,
  MAX_BYTES = Math.floor(((12 * 1024 * 1024 - 40) * 3) / 4),
  MAX_PIXELS = 60000000;
let session: PortalSession | null = null,
  file: File | null = null,
  picture = '',
  previewURL = '',
  busy = false,
  pending: PortalPending | null = null,
  successTimer: ReturnType<typeof setTimeout> | null = null,
  photoSequence = 0;
const stored = {
  get<T>(key: string): T | null {
    try {
      return JSON.parse(sessionStorage.getItem('paddock-portal-' + key)!);
    } catch {
      return null;
    }
  },
  set(key: string, value: unknown) {
    try {
      if (value === null) sessionStorage.removeItem('paddock-portal-' + key);
      else sessionStorage.setItem('paddock-portal-' + key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
};
function message(text: string, error = false) {
  $('message')!.textContent = text;
  $('message')!.className = error ? 'error' : '';
  $('message')!.hidden = !text;
}
function showScreen(id: string) {
  for (const name of ['access', 'welcome', 'editor', 'car-picker', 'photo-editor']) $(name)!.hidden = name !== id;
}
function uuid() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const hex = Array.from(b, v => v.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
function update() {
  const locked = busy || successTimer !== null;
  $<HTMLButtonElement>('send')!.disabled = locked || !picture || !$<HTMLFormElement>('car-form')!.checkValidity();
  $<HTMLFieldSetElement>('fields')!.disabled = locked || (!!pending && !!picture);
  $<HTMLButtonElement>('check-save')!.disabled = locked;
  $<HTMLButtonElement>('new-car')!.disabled = locked;
  for (const id of ['manufacturer', 'model', 'reference']) $<HTMLInputElement>(id)!.readOnly = !!pending;
  $('check-save')!.hidden = !pending;
  $('new-car')!.hidden = !pending;
  $('send')!.textContent = pending ? 'Retry same upload' : 'Send to Paddock';
}
async function request<T>(url: string, body?: object): Promise<T> {
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      signal: controller.signal,
      headers: {
        ...(session ? { Authorization: 'Bearer ' + session.token } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store'
    });
    const result = await response.json();
    if (!response.ok)
      throw Object.assign(Error(result.error || 'Paddock could not complete the request.'), {
        code: result.code,
        status: response.status
      });
    return result;
  } catch (error) {
    if ((error as Error).name === 'AbortError' || error instanceof TypeError)
      throw Error(
        'Cannot reach Paddock. Check that the Portal is on and both devices are on the same network, then try again.'
      );
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
function requireAccess(error: unknown) {
  if ((error as PortalError | null)?.status === 401) {
    session = null;
    stored.set('session', null);
    showScreen('access');
  }
  message(
    (error as PortalError).message || 'Cannot reach Paddock. Check that the Portal is on and both devices are on the same network.',
    true
  );
}
function clearPhoto() {
  photoSequence++;
  file = null;
  picture = '';
  if (previewURL) URL.revokeObjectURL(previewURL);
  previewURL = '';
  $('preview')!.hidden = true;
  $('preview')!.removeAttribute('src');
  $<HTMLInputElement>('gallery')!.value = '';
  $<HTMLInputElement>('camera')!.value = '';
  $('resize-choice')!.hidden = true;
  $('photo-info')!.textContent = 'Your original JPEG, PNG or WebP photograph is preserved.';
}
function newForm() {
  clearTimeout(successTimer as number | undefined); // null clears nothing
  successTimer = null;
  $<HTMLFormElement>('car-form')!.reset();
  pending = null;
  stored.set('pending', null);
  clearPhoto();
  $('progress')!.hidden = true;
  $('progress-text')!.textContent = '';
  showScreen('editor');
  update();
}
function success(name: string) {
  pending = null;
  stored.set('pending', null);
  busy = false;
  $<HTMLButtonElement>('send')!.disabled = true;
  $('check-save')!.hidden = true;
  $('new-car')!.hidden = true;
  $<HTMLFieldSetElement>('fields')!.disabled = true;
  $('progress')!.hidden = true;
  $('progress-text')!.textContent = 'Saved in Paddock';
  message(`✓ ${name || 'Car'} added to ${session!.collectionName}. Ready for the next car…`);
  window.scrollTo({ top: 0, behavior: 'smooth' });
  successTimer = setTimeout(() => {
    newForm();
    message('');
    $('manufacturer')!.focus();
  }, 2400);
}
async function recover() {
  const record = stored.get<PortalPending>('pending');
  if (!record) return false;
  if (record.kind === 'photos') return recoverPhotos(record);
  if (record.databaseId !== session!.databaseId || record.recoveryId !== session!.recoveryId) {
    pending = record;
    showScreen('editor');
    update();
    message(
      'The collection changed since this upload. Check the original Paddock collection before starting another car.',
      true
    );
    return true;
  }
  const receipt = await request<{ found?: boolean }>('/api/receipts/' + record.id);
  if (receipt.found) {
    showScreen('editor');
    success(record.model);
    return true;
  }
  // Nothing has committed yet. Preserve the operation ID so even a delayed
  // first request cannot create a second car after the user reselects a photo.
  pending = record;
  $<HTMLInputElement>('manufacturer')!.value = record.manufacturer;
  $<HTMLInputElement>('model')!.value = record.model;
  $<HTMLInputElement>('reference')!.value = record.reference;
  showScreen('editor');
  update();
  if (!picture) {
    $<HTMLFieldSetElement>('fields')!.disabled = false;
    message(
      'The previous upload has not been confirmed. Select the same photo and retry, or check Paddock before starting another car.',
      true
    );
  }
  return true;
}
async function connected(value: PortalSession) {
  session = value;
  stored.set('session', session);
  $('collection')!.textContent = session.collectionName;
  message('');
  if (!(await recover())) showScreen('welcome');
}
$('access-form')!.addEventListener('submit', async e => {
  e.preventDefault();
  const button = (e.submitter || $('access-form')!.querySelector('button[type=submit]')) as HTMLButtonElement | null;
  button!.disabled = true;
  try {
    await connected(await request<PortalSession>('/api/session', { code: $<HTMLInputElement>('code')!.value }));
  } catch (error) {
    requireAccess(error);
  } finally {
    button!.disabled = false;
  }
});
$('add-car')!.onclick = () => {
  newForm();
  message('');
};
$('gallery-button')!.onclick = () => $('gallery')!.click();
$('camera-button')!.onclick = () => $('camera')!.click();
const dataURL = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(Error('This photograph could not be read.'));
    reader.readAsDataURL(blob);
  });
const openImage = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(Error('This photo cannot be opened here. Try a JPEG, PNG or WebP copy.'));
    img.src = url;
  });
async function choose(selected: File | undefined) {
  if (!selected) return;
  clearPhoto();
  const sequence = photoSequence;
  file = selected;
  busy = true;
  message('');
  update();
  try {
    const head = new Uint8Array(await selected.slice(0, 12).arrayBuffer());
    const mime =
      head[0] === 255 && head[1] === 216 && head[2] === 255
        ? 'image/jpeg'
        : head[0] === 137 && head[1] === 80 && head[2] === 78 && head[3] === 71
          ? 'image/png'
          : String.fromCharCode(...head.slice(0, 4)) === 'RIFF' && String.fromCharCode(...head.slice(8, 12)) === 'WEBP'
            ? 'image/webp'
            : null;
    if (!mime)
      throw Error(
        'Choose a JPEG, PNG or WebP photo. For HEIC, export a JPEG copy from your photo app, or try Take photo.'
      );
    if (selected.size > 25 * 1024 * 1024)
      throw Error('This file exceeds 25 MiB. Export a smaller copy from your photo app.');
    const blob = selected.slice(0, selected.size, mime);
    previewURL = URL.createObjectURL(blob);
    const img = await openImage(previewURL);
    if (sequence !== photoSequence) return;
    $<HTMLImageElement>('preview')!.src = previewURL;
    $('preview')!.hidden = false;
    if (
      selected.size > MAX_BYTES ||
      img.naturalWidth * img.naturalHeight > MAX_PIXELS ||
      Math.max(img.naturalWidth, img.naturalHeight) > 20000
    ) {
      $('resize-choice')!.hidden = false;
      $('photo-info')!.textContent = 'Original selected · choose how to continue';
    } else {
      picture = await dataURL(blob);
      $('photo-info')!.textContent =
        `Original photo · ${img.naturalWidth} × ${img.naturalHeight} · ${(selected.size / 1048576).toFixed(1)} MiB`;
    }
  } catch (error) {
    message((error as Error).message, true);
  } finally {
    if (sequence === photoSequence) {
      busy = false;
      update();
      if (pending && !picture) $<HTMLFieldSetElement>('fields')!.disabled = false;
    }
  }
}
for (const id of ['gallery', 'camera'])
  $(id)!.onchange = e => {
    void choose((e.target as HTMLInputElement).files![0]);
  };
$('resize')!.onclick = async () => {
  if (!file || busy) return;
  busy = true;
  update();
  try {
    const img = await openImage(previewURL),
      factor = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)),
      canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * factor));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * factor));
    const ctx = canvas.getContext('2d');
    ctx!.fillStyle = '#fff';
    ctx!.fillRect(0, 0, canvas.width, canvas.height);
    ctx!.drawImage(img, 0, 0, canvas.width, canvas.height);
    picture = canvas.toDataURL('image/jpeg', 0.88);
    $<HTMLImageElement>('preview')!.src = picture;
    $('resize-choice')!.hidden = true;
    $('photo-info')!.textContent =
      `Smaller JPEG copy · ${canvas.width} × ${canvas.height} · your original stays on your phone`;
    message('');
  } catch (error) {
    message((error as Error).message, true);
  } finally {
    busy = false;
    update();
  }
};
$('car-form')!.oninput = update;
function upload<T>(body: object, route = '/api/cars', prefix = '') {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', route);
    xhr.timeout = 90000;
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('Authorization', 'Bearer ' + session!.token);
    xhr.upload.onprogress = e => {
      if (e.lengthComputable) {
        $<HTMLProgressElement>(prefix + 'progress')!.value = Math.round((e.loaded / e.total) * 100);
        $(prefix + 'progress-text')!.textContent =
          e.loaded === e.total ? 'Saving in Paddock…' : `Uploading… ${$<HTMLProgressElement>(prefix + 'progress')!.value}%`;
      }
    };
    xhr.onload = () => {
      let result;
      try {
        result = JSON.parse(xhr.responseText);
      } catch {
        return reject(Error('Paddock did not confirm the save. Retry the same upload.'));
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(result);
      else reject(Object.assign(Error(result.error), { code: result.code, status: xhr.status }));
    };
    xhr.onerror = xhr.ontimeout = () =>
      reject(
        Error(
          'The connection was interrupted. Keep this page open and retry; the same upload will not create another car.'
        )
      );
    xhr.send(JSON.stringify(body));
  });
}
$('car-form')!.onsubmit = async e => {
  e.preventDefault();
  if (busy || !picture) return;
  if (pending && (pending.databaseId !== session!.databaseId || pending.recoveryId !== session!.recoveryId)) {
    message('Check the original collection before starting another car.', true);
    return;
  }
  pending ??= {
    id: uuid(),
    databaseId: session!.databaseId,
    recoveryId: session!.recoveryId,
    manufacturer: $<HTMLInputElement>('manufacturer')!.value.trim(),
    model: $<HTMLInputElement>('model')!.value.trim(),
    reference: $<HTMLInputElement>('reference')!.value.trim()
  };
  if (!stored.set('pending', pending)) {
    message('Your browser cannot retain upload recovery details. Enable browser storage before sending.', true);
    update();
    return;
  }
  busy = true;
  update();
  message('');
  $('progress')!.hidden = false;
  $<HTMLProgressElement>('progress')!.value = 0;
  try {
    await upload({
      operationId: pending.id,
      manufacturer: (pending as PortalCarUpload).manufacturer,
      model: (pending as PortalCarUpload).model,
      reference: (pending as PortalCarUpload).reference,
      picture
    });
    success((pending as PortalCarUpload).model);
  } catch (error) {
    busy = false;
    update();
    requireAccess(error);
    $('progress-text')!.textContent = 'Not confirmed — safe to retry the same upload';
  }
};
$('check-save')!.onclick = async () => {
  if (busy) return;
  busy = true;
  update();
  try {
    await recover();
  } catch (error) {
    requireAccess(error);
  } finally {
    busy = false;
    update();
  }
};
$('new-car')!.onclick = () => {
  if (!busy && confirm('Check Paddock first: this upload may already have saved. Start a separate car?')) {
    newForm();
    message('');
  }
};
document.addEventListener('DOMContentLoaded', async () => {
  const token = new URLSearchParams(location.hash.slice(1)).get('join');
  history.replaceState(null, '', location.pathname);
  try {
    if (token) await connected(await request<PortalSession>('/api/session', { token }));
    else {
      session = stored.get<PortalSession>('session');
      if (session) {
        session = { ...session, ...(await request<Partial<PortalSession>>('/api/info')) };
        $('collection')!.textContent = session.collectionName;
        if (!(await recover())) showScreen('welcome');
      } else showScreen('access');
    }
  } catch (error) {
    session = null;
    stored.set('session', null);
    showScreen('access');
    message((error as Error).message, true);
  }
});
