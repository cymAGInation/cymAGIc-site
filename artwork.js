'use strict';
const $ = id => document.getElementById(id);
const SERVICE = 'https://cymagic-shirts.cymagic-shirts.workers.dev';
const params = new URLSearchParams(location.hash.slice(1));
const bench = params.get('bench') || 'https://jeffreys-macbook-pro.tail14ba8e.ts.net';
const options = ['delicate', 'balanced', 'crisp'];
const source = $('source'), cleanup = $('cleanup'), prepare = $('prepare');
const canvas = $('preview'), ctx = canvas.getContext('2d');
const status = $('status');
cleanup.value = options.includes(params.get('cleanup')) ? params.get('cleanup') : 'delicate';
let master = null, mode = 'artwork', swatch = 'checker', busy = false, customBackground = null;
let shirtImage = null;
const cache = new Map();
const sourceFromHash = params.has('gallery') ? {gallery:params.get('gallery'),at:params.get('at'),v:params.get('v')} : null;
function addSource(value, text) {
  const option = document.createElement('option'); option.value = value; option.textContent = text; source.append(option);
}
function sourceKey(value) { return value ? JSON.stringify(value) : 'live'; }
if (sourceFromHash) { addSource(sourceKey(sourceFromHash), sourceFromHash.gallery + ' Hz · Selected photo'); source.value = sourceKey(sourceFromHash); }
function currentSource() { return source.value === 'live' ? null : JSON.parse(source.value); }
function imageAt(url) {
  return new Promise((resolve,reject) => {
    const image = new Image(); image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image); image.onerror = () => reject(Error('Could not load image')); image.src = url;
  });
}
async function read(url, init = {}, timeout = 20000) {
  const response = await fetch(url, {cache:'no-store',signal:AbortSignal.timeout(timeout),...init});
  if (!response.ok) throw Error('Request failed (' + response.status + ')');
  return response;
}
function setBusy(value) {
  busy = value; source.disabled = cleanup.disabled = prepare.disabled = value;
  $('download').disabled = $('download-layout').disabled = value || !master;
  status.classList.toggle('busy', value);
  $('shirt-link').setAttribute('aria-disabled', String(value || !master));
  if(value) $('shirt-link').removeAttribute('href'); else updateShirtLink();
}
function stateFor(art) {
  const state = new URLSearchParams({bench,id:art.id,cleanup:art.cleanup});
  if(art.source) for(const key of ['gallery','at','v']) state.set(key,art.source[key]);
  return state;
}
function updateShirtLink() {
  if(!master || busy) return;
  $('shirt-link').href = 'shirt.html#' + stateFor(master);
}
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url),60000);
}
function cover(image, side) {
  const scale = Math.max(side / image.naturalWidth, side / image.naturalHeight);
  const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
  ctx.drawImage(image,(side-w)/2,(side-h)/2,w,h);
}
function render() {
  $('viewer').className = 'viewer' + (mode === 'shirt' ? ' shirt' : mode === 'artwork' && swatch !== 'checker' ? ' '+swatch : '');
  $('swatches').hidden = mode !== 'artwork';
  $('download-layout').hidden = mode === 'artwork' || mode === 'shirt';
  for(const name of ['artwork','shirt','sticker','background']) $(name+'-controls').hidden = name !== mode;
  document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed',String(b.dataset.mode === mode)));
  const captions = {artwork:'Checkerboard means transparent. Preview backgrounds are not included in your artwork PNG.',shirt:'Shirt mockup. Continue to the shirt page for sizing and checkout.',sticker:'Round black sticker layout. Transparent outside the circle. Download for your preferred printer.',background:'Background composition. Download includes the background; your master PNG stays transparent.'};
  $('caption').textContent = captions[mode];
  canvas.setAttribute('aria-label', {artwork:'Full-size transparent cymatic artwork',shirt:'Cymatic artwork on a black shirt',sticker:'Round black sticker with cymatic artwork',background:'Cymatic artwork over a custom background'}[mode]);
  if(!master) return;
  const n = master.image.naturalWidth;
  canvas.width = mode === 'shirt' ? 1024 : n; canvas.height = mode === 'shirt' ? 1280 : n;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  if(mode === 'artwork') ctx.drawImage(master.image,0,0,n,n);
  if(mode === 'shirt' && shirtImage) {
    ctx.drawImage(shirtImage,0,0,1024,1280);
    const side = 360*.75; ctx.drawImage(master.image,350+180-side/2,440+480*.42-side/2,side,side);
  }
  if(mode === 'sticker') {
    ctx.beginPath(); ctx.arc(n/2,n/2,n*.47,0,Math.PI*2); ctx.fillStyle = '#141416'; ctx.fill();
    ctx.drawImage(master.image,n*.02,n*.02,n*.96,n*.96);
  }
  if(mode === 'background') {
    if($('background-style').value === 'custom' && customBackground) cover(customBackground,n);
    else {
      const gradient = ctx.createLinearGradient(0,0,n,n);
      const colors = $('background-style').value === 'sunset' ? ['#341e57','#b84e45','#efba73'] : ['#07151e','#183c48','#10272c'];
      gradient.addColorStop(0,colors[0]);gradient.addColorStop(.55,colors[1]);gradient.addColorStop(1,colors[2]);ctx.fillStyle=gradient;ctx.fillRect(0,0,n,n);
    }
    const side = n*Number($('art-size').value)/100;ctx.drawImage(master.image,(n-side)/2,(n-side)/2,side,side);
  }
}
async function setMode(value) {
  if(value === 'shirt' && !shirtImage) {
    try { shirtImage = await imageAt('gildan-64000-black.jpg'); }
    catch { status.textContent = 'Shirt mockup could not load. Your transparent artwork is still available.';return; }
  }
  mode = value;render();
}
async function accept(id, selectedSource, selectedCleanup) {
  if(!/^[a-f0-9]{64}$/.test(id)) throw Error('Invalid design');
  const response = await read(SERVICE+'/art/'+id+'.png');
  const blob = await response.blob(), url = URL.createObjectURL(blob);
  let image;
  try { image = await imageAt(url); } finally { URL.revokeObjectURL(url); }
  return {id,source:selectedSource,cleanup:selectedCleanup,blob,image};
}
function showMaster(art) {
  master = art; cleanup.value = art.cleanup;
  history.replaceState(null,'','#'+stateFor(art));
  $('placeholder').hidden = true; canvas.hidden = false;
  $('art-code').textContent = art.image.naturalWidth+' × '+art.image.naturalHeight+' PNG · '+art.cleanup+' · Design '+art.id.slice(0,10);
  render();updateShirtLink();
  status.textContent = 'Your transparent artwork is ready. Download it or choose a layout below.';
}
async function createArtwork(existingId) {
  if(busy) return;
  const selectedSource = currentSource(), selectedCleanup = cleanup.value;
  const key = sourceKey(selectedSource)+'/'+selectedCleanup;
  setBusy(true);
  const started = Date.now();
  status.textContent = existingId ? 'Loading your transparent artwork…' : 'Removing the background and preparing print-size artwork… Usually 30–60 seconds.';
  const timer = setInterval(() => {
    if(!existingId) status.textContent = 'Preparing artwork… '+Math.floor((Date.now()-started)/1000)+' seconds elapsed. Keep this page open.';
  },1000);
  try {
    let art = selectedSource && !existingId ? cache.get(key) : null;
    if(!art) {
      let id = existingId;
      if(!id) {
        if(!/^(https:\/\/jeffreys-macbook-pro\.tail14ba8e\.ts\.net|https:\/\/[a-z0-9-]+\.trycloudflare\.com)$/.test(bench)) throw Error('Invalid camera');
        const q = new URLSearchParams({cleanup:selectedCleanup});
        if(selectedSource) for(const k of ['gallery','at','v']) q.set(k,selectedSource[k]);
        const frame = await read(bench+'/shirt.png?'+q,{},120000);
        status.textContent = 'Background removed. Saving your reusable artwork…';
        const result = await read(SERVICE+'/capture',{method:'POST',headers:{'Content-Type':'text/plain'},body:await frame.arrayBuffer()},60000);
        id = (await result.json()).id;
      }
      art = await accept(id,selectedSource,selectedCleanup);
      if(selectedSource) cache.set(key,art);
    }
    showMaster(art);
  } catch {
    if(master) {cleanup.value=master.cleanup;source.value=sourceKey(master.source);}
    status.textContent = selectedSource ? 'Could not prepare this saved photo. Select it again from the gallery and retry.' : 'Could not capture a clear pattern. Play a frequency on the dish or choose a saved gallery photo.';
  } finally {clearInterval(timer);setBusy(false);}
}
prepare.onclick = () => createArtwork();
cleanup.onchange = () => { if(master) return createArtwork(); };
source.onchange = () => {status.textContent='Photo selected. Create artwork to use it. Changing cleanup on the live dish takes a fresh photo.';};
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode));
document.querySelectorAll('[data-swatch]').forEach(b => b.onclick = () => {
  swatch=b.dataset.swatch;document.querySelectorAll('[data-swatch]').forEach(v=>v.setAttribute('aria-pressed',String(v===b)));render();
});
$('download').onclick = () => {if(master) saveBlob(master.blob,'cymagic-'+(master.source ? master.source.gallery+'Hz-' : '')+master.cleanup+'-transparent.png');};
$('download-layout').onclick = () => {if(master) canvas.toBlob(blob=>{if(blob)saveBlob(blob,'cymagic-'+master.id.slice(0,10)+'-'+mode+'.png');},'image/png');};
$('background-style').onchange = render;
$('art-size').oninput = render;
$('background-file').onchange = async () => {
  const file = $('background-file').files[0]; if(!file) return;
  if(!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size>20*1024*1024) {status.textContent='Choose a PNG, JPEG or WebP background under 20 MB.';return;}
  const url = URL.createObjectURL(file);
  try {customBackground=await imageAt(url);$('background-style').querySelector('[value="custom"]').disabled=false;$('background-style').value='custom';render();}
  catch {status.textContent='That background could not be opened. Please choose another image.';}
  finally {URL.revokeObjectURL(url);}
};
async function loadGallery() {
  try {
    const data = await (await read(bench+'/gallery')).json();
    for(const photo of data.photos) {
      const item={gallery:Number(photo.hz).toFixed(1),at:String(photo.at),v:String(photo.v)};
      const value=sourceKey(item);
      if(!Array.from(source.options).some(o=>o.value===value))addSource(value,item.gallery+' Hz · Saved photo');
    }
    $('source-note').textContent=data.photos.length ? 'Saved photos keep the same pattern when you change cleanup.' : 'No saved photos yet. Play a frequency to make a pattern.';
  } catch {$('source-note').textContent='Gallery unavailable right now. You can still load an existing design or retry a live capture.';}
}
loadGallery();
if(params.has('id') || sourceFromHash)createArtwork(params.get('id'));
