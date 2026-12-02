/*
 * Reproduce first-party Tesseract browser assets at build time.
 * Downloads are version- and archive-hash-pinned. No photo/runtime traffic to npm.
 * Optional CNC_OCR_ARCHIVES points at an already-downloaded archive directory.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, renameSync, rmSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const output=fileURLToPath(new URL('../../vendor/ocr/',import.meta.url));
const work=mkdtempSync(join(tmpdir(),'cnc-ocr-vendor-'));
const archives=[
  {name:'tesseract.js',url:'tesseract.js/-/tesseract.js-6.0.1.tgz',hash:'4a208f2560a527ea9fc339ba2fdf125c13bca6638c194a149379601a1418d0ed',
    files:{'dist/tesseract.min.js':'tesseract.min.js','dist/worker.min.js':'worker.min.js','LICENSE.md':'LICENSE-tesseract.txt','dist/tesseract.min.js.LICENSE.txt':'LICENSE-bundle.txt','dist/worker.min.js.LICENSE.txt':'LICENSE-worker.txt'}},
  {name:'core',url:'tesseract.js-core/-/tesseract.js-core-6.0.0.tgz',hash:'197b53b6bc42b7270c99b079e438992096d71a2b9b8237c6349491bd22fbd5a0',
    files:{'tesseract-core-lstm.wasm.js':'tesseract-core-lstm.wasm.js','LICENSE':'LICENSE-core.txt'}},
  ...Object.entries({
    eng:'c9bddf2e2f0a214ac7918f3f4a3caf45e09ce8674fe26662ae7787ac8927f7bb',
    rus:'57b66bc5becf6ecfeb337c4eecf3d9770e17e3ea9f2c9c28e308c5cd04ce1be2',
    ukr:'24c581d5f035936978193a8a4f832b1e0398fabd1f03bba157ff61796fa1bb3f'
  }).map(([name,hash])=>({name,hash,url:`@tesseract.js-data/${name}/-/${name}-1.0.0.tgz`,files:{[`4.0.0_best_int/${name}.traineddata.gz`]:`${name}.traineddata.gz`}}))
];
try {
  let total=0;
  const files=[];
  for(const {name,url,hash,files:members} of archives) {
    const source=join(work,name+'.tgz');
    if(process.env.CNC_OCR_ARCHIVES) copyFileSync(join(process.env.CNC_OCR_ARCHIVES,name+'.tgz'),source);
    else execFileSync('curl',['--fail','--location','--silent','--show-error','--retry','2','--max-time','90','--proto','=https','https://registry.npmjs.org/'+url,'-o',source],{stdio:'inherit'});
    const actual=createHash('sha256').update(readFileSync(source)).digest('hex');
    if(actual!==hash) throw new Error('SHA-256 mismatch: '+name);
    for(const [member,path] of Object.entries(members)){
      const data=execFileSync('tar',['-xOzf',source,'package/'+member],{maxBuffer:20*1024*1024});
      writeFileSync(join(work,path),data);
      files.push(path);
      if(!path.startsWith('LICENSE')) total+=data.length;
    }
  }
  // Include upstream trained model notice with the redistributed language files.
  const license='LICENSE-models.txt';
  writeFileSync(join(work,license),`Trained files are redistributed unmodified from @tesseract.js-data 1.0.0 (eng, rus, ukr; 4.0.0_best_int).\nProject package metadata: MIT. Upstream Tesseract trained models: Apache License 2.0.\nSources: https://github.com/naptha/tessdata and https://github.com/tesseract-ocr/tessdata_best\nSee included LICENSE-tesseract.txt for Apache License 2.0 terms.\n`);
  files.push(license);
  mkdirSync(output,{recursive:true});
  for(const path of files) {
    copyFileSync(join(work,path),join(output,path+'.new'));
    renameSync(join(output,path+'.new'),join(output,path));
  }
  console.log(`Tesseract browser OCR assets ready (${total} bytes, three language packs).`);
} finally { rmSync(work,{force:true,recursive:true}); }
