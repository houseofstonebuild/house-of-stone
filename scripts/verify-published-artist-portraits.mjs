import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

const origin='https://houseofmabwe.com';
const expected=[
  {names:['Yusufu Jamare'],sha:'d02dc9c20cc935ce2d5f9c49cd22057a2f78cf98210d8847cfe6b47863080e9a'},
  {names:['Tawanda Sere'],sha:'49d8744dfdac187728ad594fced1ff41b04e310619cff0370a8b625399fc6abd'},
  {names:['Spencer Chigombe','Spencer Rusike'],sha:'d7359d9d920518c4e79f23a5de34cd8e80cd3456da6ad7eddb435a633021aa78'},
  {names:['Charles Manyaura','Charles Manyaure'],sha:'a643e05fab737beb4b04f77f23610cb8538435bf1d5400b9269469dd752d1ce9'}
];
async function verify(){
  const response=await fetch(origin+'/content.json',{cache:'no-store',signal:AbortSignal.timeout(15000)});
  assert(response.ok,'Public catalogue HTTP '+response.status);
  const catalog=await response.json();
  assert(!catalog.works.some(work=>work.id==='zsa-017'),'Within remains public');
  for(const profile of expected){
    const matches=catalog.artists.filter(artist=>profile.names.includes(artist.name));
    assert.equal(matches.length,1,'Expected exactly one public artist for '+profile.names[0]);
    const path=catalog.assets[matches[0].portrait];
    assert.equal(path,'/media/'+profile.sha+'.webp','Portrait not published for '+profile.names[0]);
    const image=await fetch(origin+path,{cache:'no-store',signal:AbortSignal.timeout(15000)});
    assert(image.ok,'Portrait unavailable for '+profile.names[0]+': HTTP '+image.status);
    assert.equal(createHash('sha256').update(Buffer.from(await image.arrayBuffer())).digest('hex'),profile.sha,
      'Portrait bytes differ for '+profile.names[0]);
  }
  assert(!catalog.artists.some(artist=>artist.name==='Kudakwashe Nyamudeza' &&
    !catalog.works.some(work=>work.artistId===artist.id)),'Within-only artist remains public');
}
let last;
for(let attempt=0;attempt<30;attempt++){
  try{await verify();console.log('Verified the four artist portraits and Within-only artist on the public site.');process.exit(0);}
  catch(error){last=error;console.log('Attempt '+(attempt+1)+': '+error.message);if(attempt<29)await delay(10000);}
}
throw last;
