import assert from 'node:assert/strict';

const releaseId = 'owner-collection-stars-2026-12-08';
const origins = ['https://house-of-stone-production.up.railway.app', 'https://houseofmabwe.com'];
const selections = [['presence', 'hos-queen-mother'], ['rhythm', 'zsa-009']];

export function prepareCollectionStars(catalog) {
  const next = structuredClone(catalog);
  for (const [collectionId, workId] of selections) {
    const collection = next.collections.find(item => item.id === collectionId && !item.archived);
    const work = next.works.find(item => item.id === workId && !item.archived);
    assert(collection?.workIds.includes(workId) && work, 'Expected collection member missing: ' + workId);
    collection.starWorkId = workId;
    collection.workIds = [workId, ...collection.workIds.filter(id => id !== workId)];
  }
  return next;
}

export async function publishCollectionStars({db, origin, password, publicOrigin, fetchImpl = fetch}) {
  if (!origins.includes(publicOrigin)) return {skipped: 'different-service'};
  if (db.prepare('SELECT value FROM settings WHERE key=?').get(releaseId)) return {skipped: 'already-published'};
  const local = new URL(origin);
  assert(['127.0.0.1', 'localhost', '[::1]'].includes(local.hostname));
  const headers = {
    Authorization: 'Basic ' + Buffer.from('admin:' + password).toString('base64'),
    'Content-Type': 'application/json',
    Origin: publicOrigin
  };
  const api = async (path, data) => {
    const response = await fetchImpl(new URL(path, local), {
      headers, redirect: 'error', signal: AbortSignal.timeout(30000),
      ...(data ? {method: 'POST', body: JSON.stringify(data)} : {})
    });
    assert(response.ok, 'Collection star publication ' + path + ': HTTP ' + response.status);
    return response.json();
  };
  let state = await api('/api/admin/content');
  if (state.unpublished) return {skipped: 'unpublished-draft-present'};
  const next = prepareCollectionStars(state.draft);
  if (JSON.stringify(next) !== JSON.stringify(state.draft)) {
    state = await api('/api/admin/content', {revision: state.revision, catalog: next});
    state = await api('/api/admin/publish', {revision: state.revision});
  }
  const live = await api('/content.json');
  for (const [collectionId, workId] of selections) {
    const collection = live.collections.find(item => item.id === collectionId);
    assert.equal(collection?.starWorkId, workId);
    assert.equal(collection.workIds[0], workId);
  }
  db.prepare('INSERT INTO settings(key,value) VALUES (?,?)').run(releaseId, JSON.stringify({revision: state.liveRevision}));
  return {published: true, revision: state.liveRevision};
}
