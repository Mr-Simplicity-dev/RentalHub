import api from './api';

const database = () => new Promise((resolve,reject) => {
  if (!globalThis.indexedDB) return reject(new Error('Private browser draft storage is unavailable'));
  const request = indexedDB.open('rentalhub-property-drafts',1);
  request.onupgradeneeded = () => request.result.createObjectStore('drafts');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
async function transact(key, value, remove=false) {
  const db=await database();
  try { return await new Promise((resolve,reject) => {
    const tx=db.transaction('drafts',value===undefined && !remove ? 'readonly' : 'readwrite');
    const store=tx.objectStore('drafts');
    const req=remove ? store.delete(key) : value===undefined ? store.get(key) : store.put(value,key);
    tx.oncomplete=()=>resolve(req.result); tx.onerror=()=>reject(tx.error); tx.onabort=()=>reject(tx.error);
  }); } finally { db.close(); }
}
const route='/properties/draft';
export const draftStore={
  read:key=>transact(key), write:(key,value)=>transact(key,value), clear:key=>transact(key,undefined,true),
  get:async()=> (await api.get(route,{timeout:5000})).data,
  save:async(actor,scope,revision,draft)=> (await api.put(route,{actor,scope,revision,draft},{timeout:10000})).data,
  remove:async(actor,scope,revision,submissionKey)=> (await api.delete(route,{data:{actor,scope,revision,submissionKey},timeout:10000})).data,
  upload:async(actor,submissionKey,item,signal)=>{const data=new FormData();data.append('actor',actor);data.append('submission_key',submissionKey);data.append('file',new File([item.file],item.name,{type:item.mimeType}),item.name);return (await api.put(`${route}/media/${encodeURIComponent(item.id)}`,data,{signal})).data;},
  download:async(item)=>{const res=await api.get(`${route}/media/${encodeURIComponent(item.id)}`,{responseType:'blob'});return new File([res.data],item.name,{type:item.mimeType});},
};
