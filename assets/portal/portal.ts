'use strict';
const $ = (id: any) => document.getElementById(id),
  MAX_BYTES = Math.floor(((12 * 1024 * 1024 - 40) * 3) / 4),
  MAX_PIXELS = 60000000;
let session: any = null,
  file: any = null,
  picture = '',
  previewURL = '',
  busy = false,
  pending: any = null,
  successTimer: any = null,
  photoSequence = 0;
const stored = {
  get(key: any) {
    try {
      return JSON.parse(sessionStorage.getItem('paddock-portal-' + key)!);
    } catch {
      return null;
    }
  },
  set(key: any, value: any) {
    try {
      if (value === null) sessionStorage.removeItem('paddock-portal-' + key);
      else sessionStorage.setItem('paddock-portal-' + key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
};
function message(text: any, error = false) {
  $('message')!.textContent = text;
  $('message')!.className = error ? 'error' : '';
  $('message')!.hidden = !text;
}
function showScreen(id: any) {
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
  $('send')!.disabled = locked || !picture || !$('car-form')!.checkValidity();
  $('fields')!.disabled = locked || (!!pending && !!picture);
  $('check-save')!.disabled = locked;
  $('new-car')!.disabled = locked;
  for (const id of ['manufacturer', 'model', 'reference']) $(id)!.readOnly = !!pending;
  $('check-save')!.hidden = !pending;
  $('new-car')!.hidden = !pending;
  $('send')!.textContent = pending ? 'Retry same upload' : 'Send to Paddock';
}
async function request(url: any, body?: any) {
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
    if ((error as any).name === 'AbortError' || error instanceof TypeError)
      throw Error(
        'Cannot reach Paddock. Check that the Portal is on and both devices are on the same network, then try again.'
      );
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
function requireAccess(error: any) {
  if (error?.status === 401) {
    session = null;
    stored.set('session', null);
    showScreen('access');
  }
  message(
    error.message || 'Cannot reach Paddock. Check that the Portal is on and both devices are on the same network.',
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
  $('gallery')!.value = '';
  $('camera')!.value = '';
  $('resize-choice')!.hidden = true;
  $('photo-info')!.textContent = 'Your original JPEG, PNG or WebP photograph is preserved.';
}
function newForm() {
  clearTimeout(successTimer);
  successTimer = null;
  $('car-form')!.reset();
  pending = null;
  stored.set('pending', null);
  clearPhoto();
  $('progress')!.hidden = true;
  $('progress-text')!.textContent = '';
  showScreen('editor');
  update();
}
function success(name: any) {
  pending = null;
  stored.set('pending', null);
  busy = false;
  $('send')!.disabled = true;
  $('check-save')!.hidden = true;
  $('new-car')!.hidden = true;
  $('fields')!.disabled = true;
  $('progress')!.hidden = true;
  $('progress-text')!.textContent = 'Saved in Paddock';
  message(`✓ ${name || 'Car'} added to ${session.collectionName}. Ready for the next car…`);
  window.scrollTo({ top: 0, behavior: 'smooth' });
  successTimer = setTimeout(() => {
    newForm();
    message('');
    $('manufacturer')!.focus();
  }, 2400);
}
async function recover() {
  const record = stored.get('pending');
  if (!record) return false;
  if (record.kind === 'photos') return recoverPhotos(record);
  if (record.databaseId !== session.databaseId || record.recoveryId !== session.recoveryId) {
    pending = record;
    showScreen('editor');
    update();
    message(
      'The collection changed since this upload. Check the original Paddock collection before starting another car.',
      true
    );
    return true;
  }
  const receipt = await request('/api/receipts/' + record.id);
  if (receipt.found) {
    showScreen('editor');
    success(record.model);
    return true;
  }
  // Nothing has committed yet. Preserve the operation ID so even a delayed
  // first request cannot create a second car after the user reselects a photo.
  pending = record;
  $('manufacturer')!.value = record.manufacturer;
  $('model')!.value = record.model;
  $('reference')!.value = record.reference;
  showScreen('editor');
  update();
  if (!picture) {
    $('fields')!.disabled = false;
    message(
      'The previous upload has not been confirmed. Select the same photo and retry, or check Paddock before starting another car.',
      true
    );
  }
  return true;
}
async function connected(value: any) {
  session = value;
  stored.set('session', session);
  $('collection')!.textContent = session.collectionName;
  message('');
  if (!(await recover())) showScreen('welcome');
}
$('access-form')!.addEventListener('submit', async e => {
  e.preventDefault();
  const button = e.submitter || $('access-form')!.querySelector('button[type=submit]');
  button!.disabled = true;
  try {
    await connected(await request('/api/session', { code: $('code')!.value }));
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
const dataURL = (blob: any) =>
  new Promise<any>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error('This photograph could not be read.'));
    reader.readAsDataURL(blob);
  });
const openImage = (url: any) =>
  new Promise<any>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(Error('This photo cannot be opened here. Try a JPEG, PNG or WebP copy.'));
    img.src = url;
  });
async function choose(selected: any) {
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
    $('preview')!.src = previewURL;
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
    message((error as any).message, true);
  } finally {
    if (sequence === photoSequence) {
      busy = false;
      update();
      if (pending && !picture) $('fields')!.disabled = false;
    }
  }
}
for (const id of ['gallery', 'camera'])
  $(id)!.onchange = e => {
    void choose(e.target!.files[0]);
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
    $('preview')!.src = picture;
    $('resize-choice')!.hidden = true;
    $('photo-info')!.textContent =
      `Smaller JPEG copy · ${canvas.width} × ${canvas.height} · your original stays on your phone`;
    message('');
  } catch (error) {
    message((error as any).message, true);
  } finally {
    busy = false;
    update();
  }
};
$('car-form')!.oninput = update;
function upload(body: any, route = '/api/cars', prefix = '') {
  return new Promise<any>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', route);
    xhr.timeout = 90000;
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('Authorization', 'Bearer ' + session.token);
    xhr.upload.onprogress = e => {
      if (e.lengthComputable) {
        $(prefix + 'progress')!.value = Math.round((e.loaded / e.total) * 100);
        $(prefix + 'progress-text')!.textContent =
          e.loaded === e.total ? 'Saving in Paddock…' : `Uploading… ${$(prefix + 'progress')!.value}%`;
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
  if (pending && (pending.databaseId !== session.databaseId || pending.recoveryId !== session.recoveryId)) {
    message('Check the original collection before starting another car.', true);
    return;
  }
  pending ??= {
    id: uuid(),
    databaseId: session.databaseId,
    recoveryId: session.recoveryId,
    manufacturer: $('manufacturer')!.value.trim(),
    model: $('model')!.value.trim(),
    reference: $('reference')!.value.trim()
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
  $('progress')!.value = 0;
  try {
    await upload({
      operationId: pending.id,
      manufacturer: pending.manufacturer,
      model: pending.model,
      reference: pending.reference,
      picture
    });
    success(pending.model);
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
    if (token) await connected(await request('/api/session', { token }));
    else {
      session = stored.get('session');
      if (session) {
        session = { ...session, ...(await request('/api/info')) };
        $('collection')!.textContent = session.collectionName;
        if (!(await recover())) showScreen('welcome');
      } else showScreen('access');
    }
  } catch (error) {
    session = null;
    stored.set('session', null);
    showScreen('access');
    message((error as any).message, true);
  }
});
