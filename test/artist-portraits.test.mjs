import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareArtistPortraits,portraits} from '../scripts/publish-artist-portraits.mjs';

const assets=Object.fromEntries(portraits.map(p=>[p.file,'/media/'+p.sha256+'.webp']));
function fixture(){
  return {
    assets:{old:'/assets/old.webp'},
    artists:[
      {id:'t',name:'Tawanda Sere',portrait:'old'},
      {id:'s',name:'Spencer Rusike',portrait:'old'},
      {id:'c',name:'Charles Manyaure',portrait:'old'},
      {id:'k',name:'Kudakwashe Nyamudeza',portrait:'old'}
    ],
    works:[
      {id:'zsa-017',title:'Within',artistId:'k'},
      {id:'zsa-031',title:'Protection Spirit',artistId:'t'},
      {id:'other-s',artistId:'s'},
      {id:'other-c',artistId:'c'}
    ],
    collections:[{id:'kinship',starWorkId:'zsa-031',workIds:['zsa-017','zsa-031']}]
  };
}

test('publishes portraits while retaining IDs and archives the Within-only artist',()=>{
  const before=fixture(),after=prepareArtistPortraits(before,assets);
  for(const p of portraits){
    const artist=after.artists.find(a=>p.names.includes(a.name));
    assert.equal(after.assets[artist.portrait],assets[p.file]);
    assert.equal(artist.id,before.artists.find(a=>a.name===artist.name).id);
  }
  assert(after.artists.find(a=>a.id==='k').archived);
  assert(after.works.find(w=>w.id==='zsa-017').archived);
  assert.deepEqual(after.collections[0].workIds,['zsa-031']);
  assert.deepEqual(before,fixture(),'Input must remain untouched');
  assert.deepEqual(prepareArtistPortraits(after,assets),after);
});

test('keeps an artist whose other sculpture is still visible',()=>{
  const before=fixture();
  before.works.push({id:'another',artistId:'k'});
  assert.equal(prepareArtistPortraits(before,assets).artists.find(a=>a.id==='k').archived,undefined);
});

test('blocks ambiguous portrait attribution',()=>{
  const before=fixture();
  before.artists.push({id:'another-s',name:'Spencer Chigombe',portrait:'old'});
  assert.throws(()=>prepareArtistPortraits(before,assets),/Expected one active artist/);
});
