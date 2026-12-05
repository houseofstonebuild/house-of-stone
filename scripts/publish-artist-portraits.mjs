import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

export const releaseId='owner-artist-portraits-within-2026-12-05';
export const releaseOrigins=['https://house-of-stone-production.up.railway.app','https://houseofmabwe.com'];
export const portraits=[
  {names:['Tawanda Sere'],file:'tawanda-sere-portrait.webp',sha256:'49d8744dfdac187728ad594fced1ff41b04e310619cff0370a8b625399fc6abd'},
  {names:['Spencer Chigombe','Spencer Rusike'],file:'spencer-chigombe-portrait.webp',sha256:'d7359d9d920518c4e79f23a5de34cd8e80cd3456da6ad7eddb435a633021aa78'},
  {names:['Charles Manyaura','Charles Manyaure'],file:'charles-manyaura-portrait.webp',sha256:'a643e05fab737beb4b04f77f23610cb8538435bf1d5400b9269469dd752d1ce9'}
];

function findArtist(catalog,profile){
  const matches=catalog.artists.filter(artist=>!artist.archived&&profile.names.includes(artist.name));
  assert.equal(matches.length,1,'Expected one active artist for '+profile.names[0]);
  return matches[0];
}

export function prepareArtistPortraits(current,assets){
  const next=structuredClone(current);
  const matched=new Set();
  for(const profile of portraits){
    const artist=findArtist(next,profile);
    assert(!matched.has(artist.id),'Artist identity matched twice');
    matched.add(artist.id);
    const key='upload_'+profile.sha256;
    next.assets[key]=assets[profile.file];
    artist.portrait=key;
  }
  const within=next.works.find(work=>work.id==='zsa-017');
  if(within){
    within.archived=true;
    for(const collection of next.collections||[]){
      collection.workIds=collection.workIds.filter(id=>id!==within.id);
      assert(collection.starWorkId!==within.id,'Within is still featured');
    }
    const maker=next.artists.find(artist=>artist.id===within.artistId);
    // Only retire the obsolete profile if it no longer represents any visible work.
    if(maker&&!next.works.some(work=>!work.archived&&work.artistId===maker.id))maker.archived=true;
  }
  // Within once carried an attribution now known to be obsolete. Keep its ID
  // for historical records, but hide the orphaned artist profile.
  for(const artist of next.artists.filter(a=>!a.archived&&a.name==='Kudakwashe Nyamudeza')){
    if(!next.works.some(work=>!work.archived&&work.artistId===artist.id))artist.archived=true;
  }
  return next;
}

async function publishInitialArtistPortraits({db,origin,password,publicOrigin,fetchImpl=fetch}){
  if(!releaseOrigins.includes(publicOrigin))return {skipped:'different-service'};
  if(db.prepare('SELECT value FROM settings WHERE key=?').get(releaseId))return {skipped:'already-published'};
  const local=new URL(origin);
  assert(['127.0.0.1','localhost','[::1]'].includes(local.hostname),'Local publication only');
  const headers={Authorization:'Basic '+Buffer.from('admin:'+password).toString('base64'),
    'Content-Type':'application/json',Origin:publicOrigin};
  const api=async(path,data,admin=true)=>{
    const response=await fetchImpl(new URL((admin?'/api/admin/':'/')+path,local),{
      headers,redirect:'error',signal:AbortSignal.timeout(30000),
      ...(data?{method:'POST',body:JSON.stringify(data)}:{})});
    assert(response.ok,'Artist portraits '+path+': HTTP '+response.status);
    return response.json();
  };
  let state=await api('content');
  if(state.unpublished)return {skipped:'unpublished-draft-present'};
  // Validate artist assignments before uploading media to the persistent volume.
  for(const profile of portraits)findArtist(state.draft,profile);
  const assets={};
  for(const profile of portraits){
    const raw=readFileSync(new URL('../public/assets/artist-portraits/'+profile.file,import.meta.url));
    assert.equal(createHash('sha256').update(raw).digest('hex'),profile.sha256,'Portrait bytes changed');
    const uploaded=await api('media',{type:'image/webp',data:raw.toString('base64')});
    assert.equal(uploaded.key,'upload_'+profile.sha256,'Unexpected media key');
    assert.equal(uploaded.url,'/media/'+profile.sha256+'.webp','Unexpected media URL');
    assets[profile.file]=uploaded.url;
  }
  const next=prepareArtistPortraits(state.draft,assets);
  if(JSON.stringify(next)!==JSON.stringify(state.draft)){
    state=await api('content',{revision:state.revision,catalog:next});
    state=await api('publish',{revision:state.revision});
  }
  const live=await api('content.json',undefined,false);
  for(const profile of portraits){
    const artist=findArtist(live,profile);
    assert.equal(live.assets[artist.portrait],assets[profile.file],'Portrait not published: '+artist.name);
  }
  assert(!live.works.some(work=>work.id==='zsa-017'),'Within is still public');
  assert(!live.artists.some(artist=>artist.name==='Kudakwashe Nyamudeza' &&
    !live.works.some(work=>work.artistId===artist.id)),'Within-only artist is still public');
  db.prepare('INSERT INTO settings(key,value) VALUES (?,?)').run(releaseId,
    JSON.stringify({revision:state.liveRevision,publishedAt:state.publishedAt}));
  return {published:true,revision:state.liveRevision,names:portraits.map(p=>p.names[0])};
}

// Publish only Yusufu's cropped Sculpting the Future portrait.
async function publishJamarePortrait({db,origin,password,publicOrigin,fetchImpl=fetch}){
  const release='owner-yusufu-jamare-portrait-2026-12-05';
  if(!releaseOrigins.includes(publicOrigin))return {skipped:'different-service'};
  if(db.prepare('SELECT value FROM settings WHERE key=?').get(release))return {skipped:'already-published'};
  const local=new URL(origin);
  assert(['127.0.0.1','localhost','[::1]'].includes(local.hostname),'Local publication only');
  const headers={Authorization:'Basic '+Buffer.from('admin:'+password).toString('base64'),
    'Content-Type':'application/json',Origin:publicOrigin};
  const api=async(path,data)=>{
    const response=await fetchImpl(new URL(path,local),{
      headers,redirect:'error',signal:AbortSignal.timeout(30000),
      ...(data?{method:'POST',body:JSON.stringify(data)}:{})});
    assert(response.ok,'Yusufu Jamare portrait '+path+': HTTP '+response.status);
    return response.json();
  };
  let state=await api('/api/admin/content');
  if(state.unpublished)return {skipped:'unpublished-draft-present'};
  const catalog=structuredClone(state.draft);
  const artist=findArtist(catalog,{names:['Yusufu Jamare']});
  assert.equal(artist.slug,'yusufu-jamare');
  const bytes=readFileSync(new URL('../public/assets/artist-portraits/yusufu-jamare-portrait.webp',import.meta.url));
  const digest=createHash('sha256').update(bytes).digest('hex');
  assert.equal(digest,'d02dc9c20cc935ce2d5f9c49cd22057a2f78cf98210d8847cfe6b47863080e9a','Yusufu Jamare portrait bytes changed');
  const key='upload_'+digest, url='/media/'+digest+'.webp';
  const credit='Portrait source: Nelson Family Life Foundation, Sculpting the Future.';
  const hasCredit=artist.biography?.includes(credit);
  if(artist.portrait!==key || catalog.assets[key]!==url || !hasCredit){
    const media=await api('/api/admin/media',{type:'image/webp',data:bytes.toString('base64')});
    assert.equal(media.key,key);
    assert.equal(media.url,url);
    artist.portrait=key;
    catalog.assets[key]=url;
    if(!hasCredit)artist.biography=[artist.biography,credit].filter(Boolean).join('\n\n');
    state=await api('/api/admin/content',{revision:state.revision,catalog});
    state=await api('/api/admin/publish',{revision:state.revision});
  }
  const live=await api('/content.json');
  assert.equal(live.assets[findArtist(live,{names:['Yusufu Jamare']}).portrait],url);
  db.prepare('INSERT INTO settings(key,value) VALUES (?,?)').run(release,
    JSON.stringify({revision:state.liveRevision,publishedAt:state.publishedAt}));
  return {published:true,revision:state.liveRevision};
}

export async function publishArtistPortraits(options){
  const initial=await publishInitialArtistPortraits(options);
  const jamare=await publishJamarePortrait(options);
  return {initial,jamare};
}
