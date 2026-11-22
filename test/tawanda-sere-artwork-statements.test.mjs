import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=JSON.parse(readFileSync(new URL('../content/tawanda-sere-artwork-statements.json',import.meta.url),'utf8'));
const story=JSON.parse(readFileSync(new URL('../public/story.json',import.meta.url),'utf8'));
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const style=readFileSync(new URL('../public/round-three.css',import.meta.url),'utf8');

test('only the two artist-identified Tawanda Sere sculptures receive these statements',()=>{
  assert.equal(source.artist,'Tawanda Sere');
  assert.deepEqual(Object.keys(source.works).sort(),['zsa-012','zsa-031']);
  for(const [id,item] of Object.entries(source.works)){
    const live=story.works[id];
    assert(live,'Missing public story for '+id);
    assert.equal(live.editorialShort,item.editorialShort,'Public summary must come from the artist account');
    assert.deepEqual(live.artistStatement,item.artistStatement,'Artist story not carried to public JSON');
    assert.equal(item.artistStatement.artist,source.artist);
    assert.match(item.artistStatement.editorialNote,/Edited from the artist's account for clarity/);
    assert(item.artistStatement.paragraphs.length>=2);
    assert(item.artistStatement.paragraphs.every(p=>p.length>60));
    assert(live.closerLook,'The existing photo analysis must be preserved');
  }
});

test('artist accounts preserve specific meanings instead of previous generic interpretations',()=>{
  assert.match(story.works['zsa-031'].editorialShort,/owl/);
  assert.match(story.works['zsa-031'].artistStatement.paragraphs.join(' '),/stone.*directions/);
  assert.match(story.works['zsa-012'].editorialShort,/grandfather/);
  assert.match(story.works['zsa-012'].artistStatement.paragraphs.join(' '),/chief.*village/);
  assert(!/all Zimbabweans|everyone in Zimbabwe/i.test(
    story.works['zsa-031'].artistStatement.paragraphs.join(' ')));
});

test('artist testimony is separate from curatorial copy and legible on mobile',()=>{
  assert(app.includes("const artistStatement=story.works?.[work.id]?.artistStatement"));
  assert(app.includes("essayHost.hidden=!artistStatement"));
  assert(app.includes("essayHost.removeAttribute('aria-labelledby')"));
  assert(app.includes("artistStatement.editorialNote"));
  assert(style.includes('.hos-artist-statement-body p + p'));
  assert(style.includes('@media(max-width:700px)'));
});
