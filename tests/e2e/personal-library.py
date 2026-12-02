"""Run against a listening local server; optional CNC_TEST_URL and CHROMIUM_PATH."""
import os
from uuid import uuid4
from playwright.sync_api import sync_playwright, expect
from pathlib import Path
URL=os.getenv('CNC_TEST_URL','http://localhost:4173/')
FIXTURE=Path(__file__).resolve().parents[2]/'public/icons/cnc-calc-v2-192.png'
with sync_playwright() as p:
 opts={'executable_path':os.environ['CHROMIUM_PATH']} if os.getenv('CHROMIUM_PATH') else {}
 b=p.chromium.launch(**opts)
 context=b.new_context(viewport={'width':393,'height':852},is_mobile=True,has_touch=True)
 page=context.new_page()
 errors=[];page.on('pageerror',lambda m:errors.append(str(m)))
 page.goto(URL)
 page.wait_for_selector('#results .result')
 migrated=page.evaluate("""async suffix=>{
  const {openStorage,STORES}=await import('/src/storage/index.js');
  const name='migration-test-'+suffix;
  const v1=await new Promise(res=>{
   const r=indexedDB.open(name,1);r.onupgradeneeded=()=>{for(const store of STORES){const s=r.result.createObjectStore(store,{keyPath:'id'});s.createIndex('byCreatedAt','createdAt')}r.transaction.objectStore('tools').put({id:'old',label:'Без потерь',type:'turning',createdAt:123,updatedAt:125})};r.onsuccess=()=>res(r.result)
  });
  v1.close();
  const s=await openStorage({name});
  const x=await s.get('tools','old');
  const dummy='data:image/png;base64,iVBORw==';
  const mode=await s.putWithPhotos('modes',{name:'Проверенный режим',input:{tool:'old'},tags:['Проверен на станке']},{photoId:{dataURL:dummy}})
  const omitted=await s.put('modes',{name:'Непроверенный',input:{tool:'old'}});
  const item=await s.putWithPhotos('tools',{...x,category:'insert',checkedModeIds:[mode.id,omitted.id]},{toolPhotoId:{dataURL:dummy},packagingPhotoId:{dataURL:dummy}});
  await s.put('photos',{id:'extra',dataURL:dummy});
  const backup=await s.exportJSON({toolsOnly:true});
  let protectedReplace=false;try {await s.importJSON(backup,{replace:true})}catch {protectedReplace=true}
  let atomicInvalid=false; try{await s.putWithPhotos('tools',{id:'broken'},{toolPhotoId:{dataURL:dummy}})}catch{atomicInvalid=(await s.list('photos')).length===4}
  const bundle=JSON.parse(backup);
  const expected={old:x.label,created:item.createdAt,modeCount:bundle.data.modes.length,photoCount:bundle.data.photos.length,compatPhoto:item.photoId===item.packagingPhotoId,protectedReplace,atomicInvalid};
  const fresh=await openStorage({name:'my-backup-test-'+suffix});
  await fresh.importJSON(backup);
  expected.restored=!!(await fresh.get('photos',item.toolPhotoId));
  fresh.close();s.close();return expected;
 }""",uuid4().hex)
 assert migrated=={'old':'Без потерь','created':123,'modeCount':1,'photoCount':3,'compatPhoto':True,'protectedReplace':True,'atomicInvalid':True,'restored':True},migrated
 page.locator('#settings').click()
 page.get_by_role('button',name='Мой инструмент',exact=True).click()
 page.get_by_role('button',name='Добавить инструмент',exact=True).click()
 page.get_by_label('Маркировка',exact=True).fill('MTJNR 2525M16')
 page.get_by_label('Категория',exact=True).select_option('external-holder')
 page.get_by_label('Совместимые пластины / державки',exact=True).fill('TNMG 160404')
 page.get_by_label('Номер позиции револьверной головки',exact=True).fill('3')
 page.get_by_label('Фото инструмента',exact=True).set_input_files(str(FIXTURE))
 page.get_by_role('button',name='Сохранить',exact=True).click()
 expect(page.get_by_text('Позиция револьверной головки: 3')).to_be_visible()
 expect(page.get_by_alt_text('Фото инструмента')).to_be_visible()
 expect(page.get_by_role('button',name='Выбрать в калькуляторе')).to_have_count(0)
 page.get_by_role('button',name='В избранное',exact=True).click()
 expect(page.get_by_role('button',name='Убрать из избранного',exact=True)).to_be_visible()
 page.wait_for_function('!!navigator.serviceWorker.controller')
 context.set_offline(True)
 page.reload()
 page.locator('#settings').click()
 page.get_by_role('button',name='Мой инструмент',exact=True).click()
 page.get_by_label('Поиск в моём инструменте',exact=True).fill('tnmg-160404')
 page.get_by_label('Только избранное').check()
 page.get_by_role('button',name='★ MTJNR 2525M16 · Наружные державки').click()
 expect(page.get_by_text('Позиция револьверной головки: 3')).to_be_visible()
 page.get_by_role('button',name='Дублировать',exact=True).click()
 expect(page.get_by_role('heading',name='MTJNR 2525M16 (копия)',exact=True)).to_be_visible()
 page.once('dialog',lambda d:d.accept())
 page.get_by_role('button',name='Удалить',exact=True).click()
 expect(page.get_by_role('heading',name='Мой инструмент',exact=True)).to_be_visible()
 assert not errors,errors
 print('v1 -> v2, atomic photo writes, scoped backup, real modal save/favorite/reload/search/duplicate/delete passed',migrated)
 b.close()
