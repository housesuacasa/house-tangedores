import './style.css';
import './theme-2026.css';
import {applyBranding,loadBranding} from './branding.js';
import {bindChordTrack,isUndo} from './editor-gestures.js';
import { parseScore, parseCifraClubScore, isChord, normalizeChordSymbol, originalKeyFromFirstPhrase, songNeedsChords, chordX, placeChord, bindDrag, lyricHtml, lyricWidth, phraseInset } from './score.js';
import { editPhrases } from './phrase-editor.js';
import { renderGuitarEditor, bindGuitarEditor, stringMarker, barreGroups, fingerNumber } from './guitar-editor.js';
import { renderPianoKeyboard, bindPianoEditor, rightHandPianoChord } from './piano-editor.js';
import { guitarVoicingEvents, pianoVoicingEvents } from './audio-routing.js';
import {automaticSongFixes,normalizedSongTitle,sameChordAt} from './song-tools.js';
import {userRoles,primaryRole,hasUserRole} from './roles.js';

const root = document.querySelector('#app');
const notesSharp = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const notesFlat  = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const keys = ['C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B'];
const titleCollator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
const intervalsByQuality = [
  { test: /^(?:maj7|M7|Δ7)/, ints: [0,4,7,11] },
  { test: /^mMaj7|^mM7/i, ints: [0,3,7,11] },
  { test: /^m7b5|^ø/i, ints: [0,3,6,10] },
  { test: /^(?:dim7|°7)/i, ints: [0,3,6,9] },
  { test: /^m7/i, ints: [0,3,7,10] },
  { test: /^7/, ints: [0,4,7,10] },
  { test: /^(?:m|min)(?:aj)?/i, ints: [0,3,7] },
  { test: /^(?:dim|°|o)/i, ints: [0,3,6] },
  { test: /^(?:aug|\+)/i, ints: [0,4,8] },
  { test: /^sus2/i, ints: [0,2,7] },
  { test: /^sus4|^sus$/i, ints: [0,5,7] },
  { test: /^(?:5|no3)/i, ints: [0,7] },
  { test: /^6/, ints: [0,4,7,9] },
  { test: /^m/i, ints: [0,3,7] },
  { test: /^/, ints: [0,4,7] },
];

let songs = [];
let chordDefinitions = {};
let chordEditorSymbol = 'C';
let chordEditorInstrument = 'violao';
let chordEditorState = { frets: [-1, -1, -1, -1, -1, -1], fingers: [0,0,0,0,0,0], roots: [], barres: [], keys: [] };
let chordEditorLoadedKey = '';
let chordCatalogAdding = false;
const chordEditorQualities = ['', 'm', '7', 'm7', '9', 'm9'];
const chordEditorInversions = ['C/E','C/G','D/F#','D/A','E/G#','G/B','A/E','A/C#'];
const defaultChordEditorSymbols = [...notesSharp.flatMap(note => chordEditorQualities.map(quality => note + quality)), ...chordEditorInversions];

function chordCatalogMeta() {
  const value = chordDefinitions.__catalog || {};
  return { custom:Array.isArray(value.custom) ? value.custom : [], deleted:Array.isArray(value.deleted) ? value.deleted : [] };
}
function chordBase(symbol) {
  const root = normalizeChordSymbol(symbol).match(/^([A-G][#b]?)/)?.[1];
  const index = rootIndex(root || '');
  return index >= 0 ? notesSharp[index] : '';
}
function chordCatalogSymbols() {
  const meta = chordCatalogMeta();
  const defined = Object.keys(chordDefinitions).filter(symbol => symbol !== '__catalog' && isChord(symbol));
  return [...new Set([...defaultChordEditorSymbols,...meta.custom,...defined])].filter(symbol => !meta.deleted.includes(symbol));
}
function chordVariationLabel(symbol,base) {
  const suffix = symbol.slice(base.length);
  return ({'':'Maior','m':'Menor','7':'Maior com 7','m7':'Menor com 7','9':'Maior com 9','m9':'Menor com 9'})[suffix] || symbol;
}

function defaultChordDefinition(symbol, instrument) {
  const parts = chordParts(symbol);
  if (!parts) return instrument === 'teclado' ? {keys:[]} : {frets:[-1,-1,-1,-1,-1,-1], roots:[]};
  if (instrument === 'teclado') {
    return rightHandPianoChord(symbol);
  }
  const quality = /^maj9|^M9|^Δ9/.test(parts.suffix) ? 'maj9' : /^m9/i.test(parts.suffix) ? 'm9' : /^9/.test(parts.suffix) ? '9' : /^maj7|^M7|^Δ7/.test(parts.suffix) ? 'maj7' : /^m7/i.test(parts.suffix) ? 'm7' : /^7/.test(parts.suffix) ? '7' : /^m/i.test(parts.suffix) ? 'minor' : 'major';
  const root = parts.rootIndex;
  const names = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const open = {
    C:{major:[-1,3,2,0,1,0],minor:[-1,3,1,0,1,0]}, D:{major:[-1,-1,0,2,3,2],minor:[-1,-1,0,2,3,1]},
    E:{major:[0,2,2,1,0,0],minor:[0,2,2,0,0,0]}, G:{major:[3,2,0,0,0,3]}, A:{major:[-1,0,2,2,2,0],minor:[-1,0,2,2,1,0]}
  };
  const eShape = {major:[0,2,2,1,0,0],minor:[0,2,2,0,0,0], '7':[0,2,0,1,0,0],m7:[0,2,0,0,0,0],maj7:[0,2,1,1,0,0], '9':[0,2,0,1,0,2],m9:[0,2,0,0,0,2],maj9:[0,2,1,1,0,2]};
  const aShape = {major:[-1,0,2,2,2,0],minor:[-1,0,2,2,1,0], '7':[-1,0,2,0,2,0],m7:[-1,0,2,0,1,0],maj7:[-1,0,2,1,2,0], '9':[-1,0,2,0,2,2],m9:[-1,0,2,0,1,2],maj9:[-1,0,2,1,2,2]};
  const key = names[root];
  const eShift = (root - 4 + 12) % 12, aShift = (root - 9 + 12) % 12;
  let frets = open[key]?.[quality];
  let barres = [];
  if (!frets) {
    const useEShape = eShift <= aShift;
    const shape = useEShape ? eShape[quality] : aShape[quality];
    const shift = useEShape ? eShift : aShift;
    frets = (shape || eShape.major).map(fret => fret < 0 ? -1 : fret + shift);
    if (shift > 0) barres = [{fret:shift, first:useEShape ? 0 : 1, last:5}];
  }
  const tuning = [4,9,2,7,11,4];
  const roots = frets.map((fret,index) => fret >= 0 && (tuning[index] + fret) % 12 === root ? index : -1).filter(index => index >= 0);
  return {frets, fingers:frets.map(fret => fret > 0 ? 1 : 0), roots, barres, markers: frets.map((fret,index) => fret < 0 ? 'mute' : roots.includes(index) ? 'root' : 'open')};
}

function chordDefinition(symbol, instrument) {
  const definition = chordDefinitions[symbol]?.[instrument] || defaultChordDefinition(symbol, instrument);
  if (instrument === 'violao') definition.markers ||= definition.frets.map((fret,index) => fret < 0 ? 'mute' : definition.roots?.includes(index) ? 'root' : 'open');
  return definition;
}
let selectedId = null;
let query = '';
let currentPage = 'home';
let activeLetter = '';
let isAdmin = false;
let setupRequired = false;
let currentUser = null;
const validThemePreferences=['light'];
let themePreference='light';
function resolvedTheme(){return 'light';}
function applyTheme(){
  themePreference='light';
  document.documentElement.dataset.theme='light';
  document.documentElement.dataset.themePreference=themePreference;
  document.documentElement.style.colorScheme='light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content','#262626');
  localStorage.setItem('house-theme','light');
}
applyTheme();
let accountMode = 'login';
let adminUsers = [];
let adjustmentRequests = [];
let practiceItems = [];
let serviceEvents = [];
let lessons = [];
let notifications = [];
let auditEntries = [];
let notificationOpen = false;
let adminMenuOpen = '';
let editingServiceType = 'cult';
let editingMemberId = '';
let requestsHistoryOpen = false;
let servicesHistoryOpen = false;
let selectedAuditId = '';
let editingServiceId = null;
let activeServiceId = null;
let openServiceId = null;
let selectedLessonId = null;
let activeLessonQuizId = null;
let editingLessonId = null;
let lessonEditorSelectionRange = null;
let selectedLessonImage = null;
let lessonAdminInstrument = ['violao','piano','bateria','baixo'].includes(localStorage.getItem('house-lesson-instrument'))?localStorage.getItem('house-lesson-instrument'):'violao';
let servicePresentationMode = false;
let servicePresentationTransition = '';
const serviceDetailTabs = new Map();
let readerScale = Math.max(.9,Math.min(1.15,Number(localStorage.getItem('cifras-reader-scale')) || 1));
let selectedInstrument = ['violao','teclado'].includes(localStorage.getItem('cifras-instrument')) ? localStorage.getItem('cifras-instrument') : 'violao';
let targetKey = '';
let editorSong = null;
let cachedKeys = [];
let pendingSync = [];
let importNotice = '';
const savedHistory = new Map();
let savingEdit = false;
let audioContext;
let activeAudioNodes = [];
let chordTestAudio = null;
const chordTestManifests = new Map();
const sampleBuffers = new Map();
const esc = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[char]));
const fmtDate = (value) => value ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(new Date(value)) : '';
const fmtDateTime = (value) => value ? new Intl.DateTimeFormat('pt-BR', { dateStyle:'short',timeStyle:'short' }).format(new Date(value)) : '';
const memberFunctionOptions=[['violao','Violão'],['piano','Piano / teclado'],['guitarra','Guitarra'],['baixo','Baixo'],['bateria','Bateria'],['voz','Voz'],['apoio','Apoio vocal'],['ministro','Ministro de adoração']];
const memberFunctionLabels=Object.fromEntries(memberFunctionOptions);
const studentInstrumentOptions=[['violao','Violão'],['piano','Piano / teclado'],['bateria','Bateria'],['baixo','Contrabaixo']];
const studentInstrumentLabels=Object.fromEntries(studentInstrumentOptions);
const serviceSongCategoryLabels={pre_cult:'Pré-culto',cult:'Culto',offering:'Oferta',backup:'Backup'};
const canEditSongs=()=>isAdmin||hasUserRole(currentUser,'editor');
const isStudent=()=>hasUserRole(currentUser,'student')&&!hasUserRole(currentUser,'member','editor','minister','admin');
const hasLessonAccess=()=>Boolean(isAdmin||hasUserRole(currentUser,'student')||(currentUser?.lessonAccess&&studentInstrumentLabels[currentUser?.studentInstrument]));
const canManageEventSongs=event=>Boolean(isAdmin||event?.canManageSongs);
function uiIcon(name){
  const paths={
    pencil:'<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>',
    person:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    trash:'<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/>',
    check:'<path d="m5 12 4 4L19 6"/>',
    reject:'<path d="m6 6 12 12M18 6 6 18"/>',
  };
  return `<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true">${paths[name]||''}</svg>`;
}
function starIcon(filled=false){
  return `<svg class="favorite-star-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.7 2.86 5.8 6.4.93-4.63 4.51 1.09 6.38L12 17.31l-5.72 3.01 1.09-6.38-4.63-4.51 6.4-.93L12 2.7Z" fill="${filled?'currentColor':'none'}"/></svg>`;
}
function dragHandleIcon(){
  return '<svg class="drag-handle-icon" viewBox="0 0 20 24" aria-hidden="true"><circle cx="7" cy="6" r="1.35"/><circle cx="13" cy="6" r="1.35"/><circle cx="7" cy="12" r="1.35"/><circle cx="13" cy="12" r="1.35"/><circle cx="7" cy="18" r="1.35"/><circle cx="13" cy="18" r="1.35"/></svg>';
}
function passwordPolicyMessage(value){const password=String(value||'');if(password.length<8)return 'Use no mínimo 8 caracteres.';if(!/[A-Z]/.test(password))return 'Inclua uma letra maiúscula.';if(!/\d/.test(password))return 'Inclua um número.';if(!/[^A-Za-z0-9]/.test(password))return 'Inclua um caractere especial.';return '';}

function dbOpen() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('cifras-igreja', 2);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      if (!db.objectStoreNames.contains('songs')) db.createObjectStore('songs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      if (event.oldVersion < 2) {
        request.transaction.objectStore('songs').clear();
        request.transaction.objectStore('meta').clear();
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function cacheGetAll() {
  const db = await dbOpen();
  return new Promise((resolve, reject) => {
    const request = db.transaction('songs').objectStore('songs').getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

async function cachePut(song) {
  const db = await dbOpen();
  return new Promise((resolve, reject) => {
    const request = db.transaction('songs', 'readwrite').objectStore('songs').put(song);
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
  });
}

async function cacheDelete(id) {
  const db = await dbOpen();
  return new Promise((resolve, reject) => {
    const request = db.transaction('songs', 'readwrite').objectStore('songs').delete(id);
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
  });
}

async function clearProtectedCache(){
  const db=await dbOpen();
  await new Promise((resolve,reject)=>{
    const transaction=db.transaction(['songs','meta'],'readwrite');
    transaction.objectStore('songs').clear();
    for(const key of ['pending','remote-keys','chord-definitions'])transaction.objectStore('meta').delete(key);
    transaction.oncomplete=resolve;transaction.onerror=()=>reject(transaction.error);
  });
  if('caches' in window){
    const names=await caches.keys().catch(()=>[]);
    await Promise.all(names.filter(name=>name.startsWith('cifras-')).map(name=>caches.delete(name)));
  }
  pendingSync=[];cachedKeys=[];
}

async function metaGet(key) {
  const db = await dbOpen();
  return new Promise((resolve) => {
    const request = db.transaction('meta').objectStore('meta').get(key);
    request.onsuccess = () => resolve(request.result?.value);
    request.onerror = () => resolve(undefined);
  });
}

async function metaPut(key, value) {
  const db = await dbOpen();
  return new Promise((resolve, reject) => {
    const request = db.transaction('meta', 'readwrite').objectStore('meta').put({ key, value });
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
  });
}

async function loadLibrary() {
  pendingSync = await metaGet('pending') || [];
  try {
    const [authResponse, accountResponse] = await Promise.all([fetch('/api/auth/state'),fetch('/api/account/state')]);
    let legacyAdmin=isAdmin;
    if (authResponse.ok) {
      const auth = await authResponse.json();
      legacyAdmin = Boolean(auth.authenticated);
      setupRequired = Boolean(auth.setupRequired);
    }
    if(accountResponse.ok&&accountResponse.headers.get('content-type')?.includes('application/json')){
      const account=await accountResponse.json();currentUser=account.user || null;
      applyTheme();
    }
    isAdmin=legacyAdmin||hasUserRole(currentUser,'admin');
    const canView=isAdmin||userRoles(currentUser).some(role=>['member','editor','minister','student','admin'].includes(role));
    if(!canView){
      songs=[];chordDefinitions={};adminUsers=[];adjustmentRequests=[];practiceItems=[];serviceEvents=[];lessons=[];
      await clearProtectedCache();render();return;
    }
    const requests={response:fetch('/api/songs'),chordResponse:fetch('/api/chords'),practiceResponse:fetch('/api/practice'),servicesResponse:fetch('/api/services'),lessonsResponse:fetch('/api/lessons'),notificationsResponse:fetch('/api/notifications')};
    if(isAdmin){requests.userResponse=fetch('/api/admin/users');requests.requestResponse=fetch('/api/admin/requests');requests.auditResponse=fetch('/api/admin/audit');}
    const responses=Object.fromEntries(await Promise.all(Object.entries(requests).map(async([key,promise])=>[key,await promise])));
    const {response,chordResponse,practiceResponse,servicesResponse,lessonsResponse,notificationsResponse,userResponse,requestResponse,auditResponse}=responses;
    if (!response.ok) throw new Error('Servidor indisponível');
    const remote = await response.json();
    if (chordResponse.ok) { chordDefinitions = await chordResponse.json(); await metaPut('chord-definitions', chordDefinitions); }
    practiceItems=practiceResponse.ok ? await practiceResponse.json() : [];
    serviceEvents=servicesResponse.ok ? await servicesResponse.json() : [];
    lessons=lessonsResponse?.ok ? await lessonsResponse.json() : [];
    notifications=notificationsResponse.ok ? await notificationsResponse.json() : [];
    adminUsers=userResponse?.ok ? await userResponse.json() : [];
    adjustmentRequests=requestResponse?.ok ? await requestResponse.json() : [];
    auditEntries=auditResponse?.ok ? await auditResponse.json() : [];
    const previousRemoteKeys=await metaGet('remote-keys') || [];
    const queued = new Set(pendingSync.map((item) => item.song.id));
    const merged = [...remote.filter((song) => !queued.has(song.id)), ...pendingSync.filter((item) => item.operation !== 'delete').map((item) => item.song)];
    const mergedIds=new Set(merged.map(song=>song.id));
    for(const oldId of previousRemoteKeys)if(!mergedIds.has(oldId)&&!queued.has(oldId))await cacheDelete(oldId);
    for (const song of merged) await cachePut(song);
    songs = merged;
    cachedKeys = merged.map((song) => song.id);
    await metaPut('remote-keys', cachedKeys);
  } catch {
    songs = [];
    chordDefinitions = {};
    adminUsers=[];adjustmentRequests=[];practiceItems=[];serviceEvents=[];lessons=[];
    await clearProtectedCache().catch(()=>{});
  }
  if (!selectedId && songs.length) selectedId = songs[0].id;
  if (selectedId && !songs.some((song) => song.id === selectedId)) selectedId = songs[0]?.id || null;
  render();
  if (navigator.onLine && pendingSync.length) syncPending();
}

let accessCheckRunning=false;
async function refreshAccessState(){
  if(accessCheckRunning||!navigator.onLine)return;
  accessCheckRunning=true;
  try{
    const [authResponse,accountResponse]=await Promise.all([fetch('/api/auth/state'),fetch('/api/account/state')]);
    if(!authResponse.ok||!accountResponse.ok)return;
    const auth=await authResponse.json(),account=await accountResponse.json();
    const nextUser=account.user || null;
    const nextIsAdmin=Boolean(auth.authenticated)||hasUserRole(nextUser,'admin');
    const changed=nextIsAdmin!==isAdmin||nextUser?.id!==currentUser?.id||JSON.stringify(userRoles(nextUser))!==JSON.stringify(userRoles(currentUser));
    if(changed){isAdmin=nextIsAdmin;currentUser=nextUser;selectedId=null;activeServiceId=null;await loadLibrary();}
  }catch{}
  finally{accessCheckRunning=false;}
}

async function syncPending(redraw = true) {
  if (!pendingSync.length || !navigator.onLine) return;
  const nextQueue = [...pendingSync];
  for (const item of nextQueue) {
    try {
      const response = await fetch(item.operation === 'create' ? '/api/songs' : item.operation === 'delete' ? `/api/songs/${item.song.id}?expectedVersion=${item.expectedVersion}` : `/api/songs/${item.song.id}`, {
        method: item.operation === 'create' ? 'POST' : item.operation === 'delete' ? 'DELETE' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: item.operation === 'delete' ? undefined : JSON.stringify(item.operation === 'create' ? item.song : { song: item.song, expectedVersion: item.expectedVersion }),
      });
      if (response.status === 409) {
        const conflict = await response.json();
        showToast(`Conflito ao sincronizar “${item.song.title}”. Uma cópia local foi mantida.`);
        await metaPut(`conflict-${item.song.id}`, conflict.current);
        continue;
      }
      if (response.status === 202) {
        const pendingResult=await response.json().catch(()=>({}));
        pendingSync=pendingSync.filter(entry=>entry.song.id!==item.song.id);
        await metaPut('pending',pendingSync);
        if(item.operation==='create'){
          songs=songs.filter(song=>song.id!==item.song.id);
          await cacheDelete(item.song.id);
        }else if(navigator.onLine){
          const latest=await fetch('/api/songs').then(result=>result.ok?result.json():null).catch(()=>null);
          if(Array.isArray(latest))songs=latest;
        }
        showToast('Alteração enviada para revisão dos administradores.');
        continue;
      }
      if (!response.ok && !(item.operation === 'delete' && response.status === 404)) throw new Error('Falha ao sincronizar');
      const saved = response.status === 204 ? item.song : await response.json();
      if (item.operation !== 'delete') {
        await cachePut(saved);
        if(item.operation==='create'){
          const titleKey=normalizedSongTitle(saved.title);
          const stale=songs.filter(song=>song.id!==saved.id&&normalizedSongTitle(song.title)===titleKey);
          for(const duplicate of stale)await cacheDelete(duplicate.id);
          if(saved.id!==item.song.id)await cacheDelete(item.song.id);
          songs=songs.filter(song=>song.id===saved.id||normalizedSongTitle(song.title)!==titleKey);
          if(!songs.some(song=>song.id===saved.id))songs.unshift(saved);
          if(stale.length||saved.id!==item.song.id)showToast(`“${item.song.title}” já existia. Foi mantida a versão mais completa.`);
        }
      }
      else await cacheDelete(item.song.id);
      pendingSync = pendingSync.filter((entry) => entry.song.id !== item.song.id);
      await metaPut('pending', pendingSync);
      if (item.operation !== 'delete') songs = songs.map((song) => song.id === saved.id ? saved : song);
    } catch {
      break;
    }
  }
  if (redraw) render();
}

function queueSong(song, operation = 'update', expectedVersion = song.version || 1) {
  const existing = pendingSync.find((item) => item.song.id === song.id);
  const nextOperation = existing?.operation === 'create' ? 'create' : operation;
  const originalVersion = existing?.expectedVersion ?? expectedVersion;
  pendingSync = pendingSync.filter((item) => item.song.id !== song.id);
  pendingSync.push({ song, operation: nextOperation, expectedVersion: originalVersion });
  metaPut('pending', pendingSync);
  cachePut(song);
}

function rootIndex(rootName) {
  const normalized = rootName.replace('♭', 'b').replace('♯', '#');
  return notesSharp.indexOf(normalized.replace('Db', 'C#').replace('Eb', 'D#').replace('Gb', 'F#').replace('Ab', 'G#').replace('Bb', 'A#'));
}

function spellNote(index, useFlats = false) {
  return (useFlats ? notesFlat : notesSharp)[((index % 12) + 12) % 12];
}

function transposeChord(symbol, semitones, flats = false) {
  const match = String(symbol).trim().match(/^([A-G])([#b♯♭]?)(.*)$/);
  if (!match) return symbol;
  const [, letter, accidental, rest] = match;
  const slash = rest.match(/^(.*)\/([A-G])([#b♯♭]?)$/);
  const suffix = slash ? slash[1] : rest;
  const bassLetter = slash?.[2];
  const bassAccidental = slash?.[3];
  const root = rootIndex(letter + accidental);
  if (root < 0) return symbol;
  let bass = '';
  if (bassLetter) {
    const bassIndex = rootIndex(bassLetter + (bassAccidental || ''));
    bass = `/${spellNote(bassIndex + semitones, flats)}`;
  }
  return `${spellNote(root + semitones, flats)}${suffix}${bass}`;
}

function chordParts(symbol) {
  const match = normalizeChordSymbol(symbol).match(/^([A-G])([#b♯♭]?)(.*)$/);
  if (!match) return null;
  const [, letter, accidental, rest] = match;
  const slash = rest.match(/^(.*)\/([A-G])([#b♯♭]?)$/);
  const suffix = slash ? slash[1] : rest;
  const bassLetter = slash?.[2];
  const bassAccidental = slash?.[3];
  const rootIndexValue = rootIndex(letter + accidental);
  const definition = intervalsByQuality.find((item) => item.test.test(suffix));
  return { root: letter + accidental, rootIndex: rootIndexValue, suffix, bass: bassLetter ? bassLetter + (bassAccidental || '') : '', intervals: definition?.ints || [0,4,7] };
}

function chordNotes(symbol) {
  const parts = chordParts(symbol);
  if (!parts || parts.rootIndex < 0) return [];
  let intervals = [...parts.intervals];
  if (/^m6/i.test(parts.suffix)) intervals = [0,3,7,9];
  if (/^m9/i.test(parts.suffix)) { if (!intervals.includes(10)) intervals.push(10); if (!intervals.includes(2)) intervals.push(2); }
  if (/add9/.test(parts.suffix) && !intervals.includes(2)) intervals.push(2);
  if (/m7b5|ø/.test(parts.suffix)) intervals = [0,3,6,10];
  if (/^(?:maj|M|Δ)?9/.test(parts.suffix)) {
    if (!intervals.includes(/^(?:maj|M|Δ)/.test(parts.suffix) ? 11 : 10)) intervals.push(/^(?:maj|M|Δ)/.test(parts.suffix) ? 11 : 10);
    if (!intervals.includes(2)) intervals.push(2);
  }
  if (/11/.test(parts.suffix)) {
    if (!intervals.includes(10)) intervals.push(10);
    if (!intervals.includes(2)) intervals.push(2);
    if (!intervals.includes(5)) intervals.push(5);
  }
  if (/13/.test(parts.suffix)) {
    if (!intervals.includes(10)) intervals.push(10);
    if (!intervals.includes(2)) intervals.push(2);
    if (!intervals.includes(5)) intervals.push(5);
    if (!intervals.includes(9)) intervals.push(9);
  }
  const notes = intervals.map((interval) => spellNote(parts.rootIndex + interval, parts.root.includes('b')));
  if (parts.bass) {
    const index = notes.indexOf(parts.bass);
    if (index >= 0) notes.unshift(...notes.splice(index, 1));
    else notes.unshift(parts.bass);
  }
  return notes;
}

async function loadSample(url) {
  if (sampleBuffers.has(url)) return sampleBuffers.get(url);
  const response = await fetch(url);
  if (!response.ok) throw new Error('Amostra de instrumento indisponível.');
  const buffer = await audioContext.decodeAudioData(await response.arrayBuffer());
  sampleBuffers.set(url, buffer);
  return buffer;
}

async function playChord(notes, instrument = 'violao', definition) {
  if (!notes?.length) return;
  if (chordTestAudio) { chordTestAudio.pause(); chordTestAudio.currentTime=0; chordTestAudio=null; }
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return;
  audioContext ||= new AudioCtor();
  if (audioContext.state === 'suspended') await audioContext.resume();
  activeAudioNodes.forEach(node => { try { node.stop(); } catch {} });
  activeAudioNodes = [];
  const guitar = instrument === 'violao';
  const pitches = notes.map(rootIndex).filter(pitch => pitch >= 0);
  const sourceInfo = guitar ? guitarVoicingEvents(definition) : pianoVoicingEvents(definition,pitches);
  if (!sourceInfo.length) return;
  try {
    const buffers = await Promise.all(sourceInfo.map(item => loadSample(item.url)));
    const now = audioContext.currentTime + 0.04;
    const master = audioContext.createGain();
    master.gain.value = guitar ? 0.82 : 0.72;
    master.connect(audioContext.destination);
    buffers.forEach((buffer,index) => {
      const item = sourceInfo[index];
      const source = audioContext.createBufferSource();
      const gain = audioContext.createGain();
      // Uma palhetada natural percorre as cordas graves para as agudas em
      // poucos milissegundos. A ordem é sempre a ordem física das cordas.
      const start = now + (guitar ? index * 0.028 : 0);
      const offset = Math.min(0.008,Math.max(0,buffer.duration-0.02));
      const duration = Math.min(Math.max(0.2,buffer.duration-offset),guitar ? 3.4 : 4.0);
      source.buffer = buffer;
      source.playbackRate.value = Math.pow(2, (item.midi - item.sampleMidi) / 12);
      const level = guitar ? Math.max(0.15,0.24-index*0.012) : 0.18;
      gain.gain.setValueAtTime(level,start);
      gain.gain.setValueAtTime(level,start+Math.max(0.05,duration-0.38));
      gain.gain.exponentialRampToValueAtTime(0.0001,start+duration);
      source.connect(gain).connect(master);
      source.start(start,offset,duration);
      source.stop(start+duration+0.02);
      activeAudioNodes.push(source);
    });
  } catch {
    showToast('Não foi possível carregar a gravação do instrumento.');
  }
}

function recordedChordSymbol(symbol) {
  const parts=chordParts(symbol);
  if(!parts||parts.rootIndex<0)return normalizeChordSymbol(symbol);
  const bassIndex=parts.bass?rootIndex(parts.bass):-1;
  return `${notesSharp[parts.rootIndex]}${parts.suffix}${bassIndex>=0?`/${notesSharp[bassIndex]}`:''}`;
}

async function playRecordedChord(symbol,instrument) {
  const pack=instrument==='teclado'?'piano-pack':'guitar-pack';
  const audioVersion=instrument==='teclado'?'piano-c3-b4-v2':'guitar-steel-v1';
  const manifestUrl=`/audio/chords/test/${pack}/manifesto.json?v=${audioVersion}`;
  let manifest=chordTestManifests.get(pack);
  if(!manifest){const response=await fetch(manifestUrl);if(!response.ok)throw new Error('Pacote de teste indisponível.');manifest=await response.json();chordTestManifests.set(pack,manifest);}
  const canonical=recordedChordSymbol(symbol),entry=manifest.chords?.[canonical];
  if(!entry?.file)throw new Error(`O acorde ${symbol} ainda não possui áudio de teste.`);
  activeAudioNodes.forEach(node=>{try{node.stop();}catch{}});activeAudioNodes=[];
  if(chordTestAudio){chordTestAudio.pause();chordTestAudio.currentTime=0;}
  chordTestAudio=new Audio(`/audio/chords/test/${pack}/${entry.file}?v=${audioVersion}`);chordTestAudio.volume=.9;
  await chordTestAudio.play();
}

function intervalBetween(target, source) {
  let interval = (keyIndex(target) - keyIndex(source) + 12) % 12;
  if (interval > 6) interval -= 12;
  return interval;
}

let measureCanvasContext;
function measureTextPx(text, bold = false) {
  if (!measureCanvasContext) measureCanvasContext = document.createElement('canvas').getContext('2d');
  const sample = document.querySelector('.score-lyric, .lyric-text');
  const size = window.matchMedia('(max-width: 620px)').matches ? '14px' : '15px';
  if (sample) {
    const style = getComputedStyle(sample);
    measureCanvasContext.font = `${bold ? 700 : style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  } else measureCanvasContext.font = `${bold ? 700 : 500} ${size} "DM Sans", "Segoe UI", sans-serif`;
  return Math.max(0, measureCanvasContext.measureText(String(text || '').replace(/\t/g, '    ')).width);
}

function currentSong() { return songs.find((song) => song.id === selectedId); }

function initialLetter(title) {
  const plain = String(title || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return plain.match(/[A-Za-z]/)?.[0]?.toUpperCase() || '#';
}

function sortedSongs(list) {
  return [...list].sort((a, b) => titleCollator.compare(a.title, b.title));
}

function renderSongRows(filtered, editable = false) {
  const ordered = sortedSongs(filtered);
  if (!ordered.length) return `<div class="empty-list"><span class="empty-note">♫</span><strong>${query ? 'Nenhuma música encontrada' : 'Nenhuma música nesta letra'}</strong><span>${query ? 'Tente outro título.' : (isAdmin ? 'Use a página Importar para adicionar músicas.' : 'Ainda não há músicas cadastradas.')}</span></div>`;
  return `<div class="letter-items">${ordered.map((song) => {
    const needsChords = editable && songNeedsChords(song);
    const needsReview = editable && Boolean(song.needsReview);
    return `<div class="song-row-wrap ${needsChords ? 'needs-chords' : ''} ${needsReview ? 'needs-review' : ''}"><button class="song-row" data-song="${esc(song.id)}"><span class="song-icon">♫</span><span class="song-row-text"><strong>${esc(song.title)}</strong><span class="song-statuses">${needsChords ? '<small class="song-chord-status"><span aria-hidden="true">●</span> Precisa cifrar</small>' : ''}${needsReview ? '<small class="song-review-status"><span aria-hidden="true">●</span> Revisar</small>' : ''}</span></span></button>${editable ? `<button class="icon-button row-edit" data-edit-song="${esc(song.id)}" aria-label="Editar ${esc(song.title)}" title="Editar">${uiIcon('pencil')}</button><button class="icon-button row-delete" data-delete-song="${esc(song.id)}" aria-label="Remover ${esc(song.title)}" title="Remover">${uiIcon('trash')}</button>` : ''}</div>`;
  }).join('')}</div>`;
}

function songMatches(song, value) {
  const needle = String(value || '').toLocaleLowerCase('pt-BR').trim();
  if (!needle) return true;
  return `${song.title || ''}\n${song.text || ''}`.toLocaleLowerCase('pt-BR').includes(needle);
}

function renderLetterGrid() {
  return `<div class="alphabet-grid">${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((letter) => {
    const count = songs.filter((song) => initialLetter(song.title) === letter).length;
    return `<button class="letter-card ${activeLetter === letter ? 'active' : ''}" data-letter="${letter}"><strong>${letter}</strong><small>${count}</small></button>`;
  }).join('')}</div>`;
}

function renderMusicPage() {
  const current = currentSong();
  if (current) return renderSong(current, false);
  const matching = songs.filter((song) => songMatches(song, query));
  const list = query ? matching : activeLetter ? matching.filter((song) => initialLetter(song.title) === activeLetter) : [];
  return `<section class="catalog-page"><p class="eyebrow">BIBLIOTECA COMPARTILHADA</p><h1 class="page-title">Músicas</h1><label class="search-box catalog-search"><span>⌕</span><input id="search" type="search" placeholder="Buscar título, frase ou palavra" value="${esc(query)}" /></label><h2 class="section-title">Pastas por letra</h2>${renderLetterGrid()}<section class="catalog-results"><div class="results-heading"><h2>${query ? 'Resultados da busca' : activeLetter ? `Músicas com ${esc(activeLetter)}` : 'Escolha uma letra'}</h2>${activeLetter && !query ? `<button class="text-button" id="clear-letter">Ver todas as letras</button>` : ''}</div>${list.length || query || activeLetter ? renderSongRows(list) : '<p class="quiet-note">Toque em uma letra para abrir a lista de músicas.</p>'}</section><p class="library-footer">${songs.length} ${songs.length === 1 ? 'música' : 'músicas'} na biblioteca</p></section>`;
}

function renderSessionInfo(id,title,memberItems,adminItems=[]){
  return '';
}

function renderCurrentHelp(){
  const guides={
    music:{title:'Como usar a biblioteca',member:['Pesquise pelo título ou por qualquer palavra presente na letra.','Use as pastas de A a Z para navegar em ordem alfabética.','Ao abrir uma música, escolha o tom e o instrumento; tocar numa cifra abre seu desenho e o áudio.','A estrela adiciona a música à Prática. O modo tela cheia deixa somente a letra e as cifras.','Se encontrar um erro, use “Solicitar ajuste” para enviar a correção aos administradores.'],admin:['Esta área é o visualizador final da biblioteca e não altera a cifra original.','Pesquise por título ou conteúdo, teste transposições e confira o resultado publicado.','Use a estrela para montar sua Prática e a tela cheia durante o ensaio ou culto.','Alterações permanentes devem ser feitas na página Editar.']},
    practice:{title:'Como usar a Prática',member:['Favorite uma música pelo botão de estrela no visualizador para trazê-la a esta lista.','Pressione e segure uma música; depois arraste para mudar a ordem.','Toque no título para abrir a cifra. A estrela no fim da linha remove a música da Prática.','Esta lista é pessoal: cada usuário vê e organiza somente as próprias músicas.'],admin:['A Prática funciona como uma lista pessoal, mesmo para administradores.','Favorite músicas no visualizador, pressione e segure para reordenar e use a estrela para remover.','As mudanças desta lista não alteram o repertório oficial de Culto.']},
    services:{title:'Como usar a programação de Culto',member:['Abra “Ver detalhes” para alternar entre Músicas, Tangedores e Chat.','Na aba Tangedores, toque numa vaga disponível para assumir a função. Toque novamente na sua vaga para liberá-la.','Ao escolher outra vaga livre, sua função anterior é substituída automaticamente. Vagas de outros membros não podem ser alteradas.','O Chat é liberado para o ministro e para os músicos inscritos naquele culto.','O tom mostrado nas músicas foi definido pela administração. Em tela cheia, deslize para a esquerda ou direita para avançar ou voltar na lista.'],admin:['Use “Criar culto”; somente a data é obrigatória. Ministro e músicas podem ser adicionados agora ou depois.','Ao incluir uma música, defina o tom que será exibido por padrão para todos.','Use Editar para completar ou corrigir a programação e Excluir para remover o evento.','Acompanhe a escala na aba Tangedores e a conversa da equipe na aba Chat.','Pressione e segure uma música da lista para alterar sua ordem.','Depois da data, o culto sai da programação ativa e permanece no Histórico, visível apenas para administradores.']},
    import:{title:'Como importar músicas',member:[],admin:['Arquivos Word, PDF e PowerPoint podem ser enviados individualmente ou por pasta.','Também é possível colar um link público do Cifra Club ou inserir letra e cifras manualmente.','Toda importação abre primeiro no editor de revisão; confira título, letra, cifras e tom antes de salvar.','PDFs em formato de imagem podem exigir correção manual quando não houver texto extraível.']},
    edit:{title:'Como editar músicas',member:[],admin:['Escolha uma pasta de A a Z ou pesquise por título e conteúdo. As etiquetas indicam músicas sem cifras suficientes ou marcadas para revisão.','Abra uma música e use o lápis para o editor completo. Três cliques na faixa de cifras adicionam um acorde.','Clique na letra, na faixa de cifras ou numa cifra para definir o conteúdo do Ctrl+C. Use Shift para selecionar várias cifras ou vários conjuntos completos.','O seletor Parte da frase aplica Estrofe, Coro e outras classificações a todos os conjuntos selecionados. Ctrl+Z desfaz e Ctrl+V cola no local escolhido.','Arraste cifras horizontalmente para alinhar com a sílaba exata. Revise tom original, BPM e formatação antes de salvar.']},
    chords:{title:'Como editar o dicionário de acordes',member:[],admin:['Alterne entre violão e teclado, escolha a nota-base e depois sua variação.','No violão, os cliques percorrem os dedos 1 a 5; quatro cordas na mesma casa formam uma pestana. O botão direito remove uma marcação.','No teclado, clique nas teclas para inserir e numerar os dedos; o botão direito remove.','Salvar atualiza o desenho usado por todas as músicas. Limpar apaga somente o desenho que está sendo editado.','Novo acorde adiciona uma nomenclatura ao catálogo; Excluir remove a variação selecionada.']},
    members:{title:'Como administrar membros',member:[],admin:['Cadastros novos começam sem acesso à biblioteca.','Altere o cargo para Membro para liberar apenas visualização, Prática, Culto e solicitações.','O cargo Administrador libera importação, edição de músicas, acordes, membros e solicitações.','Voltar o cargo para pendente suspende o acesso. Senhas nunca são mostradas nem armazenadas em texto legível.']},
    requests:{title:'Como tratar solicitações',member:[],admin:['A primeira seção reúne novos cadastros; aprove somente pessoas reconhecidas pela administração.','A segunda seção contém pedidos de correção enviados a partir das músicas.','Abra a música para conferir o pedido e altere a situação para Nova, Em análise ou Concluída.']},
  };
  if(currentPage==='home'||currentPage==='chords')return '';
  const guide=guides[currentPage];
  if(!guide)return '';
  return `<div class="global-session-info">${renderSessionInfo('page-session-help',guide.title,guide.member,guide.admin)}</div>`;
}

function practiceSongs(){return practiceItems.map(item=>songs.find(song=>song.id===item.songId)).filter(Boolean);}
function renderPracticePage(){
  const current=currentSong();if(current)return renderSong(current,false);
  const list=practiceSongs();
  return `<section class="catalog-page practice-page"><p class="eyebrow">PREPARAÇÃO PESSOAL</p><h1 class="page-title">Prática</h1><p class="page-intro">Suas músicas favoritadas ficam aqui até você removê-las. Pressione e segure uma música para arrastá-la até a posição desejada.</p><div class="ordered-song-list" id="practice-list">${list.map((song,index)=>`<article class="ordered-song-row reorderable-row" data-practice-song="${esc(song.id)}"><span class="order-number">${index+1}</span><button class="ordered-song-open" data-song="${esc(song.id)}"><strong>${esc(song.title)}</strong></button><span class="drag-handle" aria-hidden="true">${dragHandleIcon()}</span><button class="favorite-remove" type="button" data-no-reorder data-practice-remove="${esc(song.id)}" aria-label="Remover dos favoritos">${starIcon(true)}</button></article>`).join('')||'<div class="empty-list"><span class="empty-note">☆</span><strong>Nenhuma música favoritada</strong><span>Abra uma música e toque na estrela para adicioná-la.</span></div>'}</div></section>`;
}

function lessonInstrumentLabel(instrument){return ({violao:'Violão',piano:'Piano',bateria:'Bateria',baixo:'Contrabaixo'})[instrument]||'Instrumento';}
function lessonInstrumentIcon(instrument){return ({violao:'/icons/instruments/acoustic-guitar.png',piano:'/icons/instruments/keyboard.png',bateria:'/icons/instruments/drums.png',baixo:'/icons/instruments/bass.png'})[instrument]||'/icons/instruments/acoustic-guitar.png';}
function lessonMaterialIcon(type){return ({pdf:'PDF',video:'▶',image:'IMG',table:'▦',text:'TXT'})[type]||'TXT';}
function youtubeEmbedUrl(value){
  try{
    const url=new URL(String(value||'').trim());
    const host=url.hostname.toLowerCase().replace(/^www\./,'');
    let id='';
    if(host==='youtu.be')id=url.pathname.split('/').filter(Boolean)[0]||'';
    else if(host==='youtube.com'||host==='m.youtube.com'){
      if(url.pathname==='/watch')id=url.searchParams.get('v')||'';
      else if(url.pathname.startsWith('/embed/'))id=url.pathname.split('/')[2]||'';
      else if(url.pathname.startsWith('/shorts/'))id=url.pathname.split('/')[2]||'';
    }
    return /^[a-zA-Z0-9_-]{6,20}$/.test(id)?`https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1&playsinline=1`:'';
  }catch{return '';}
}
function lessonMaterialStyle(material){
  const size=Math.max(12,Math.min(36,Number(material?.fontSize)||18));
  return `font-size:${size}px;font-weight:${material?.bold?700:500};text-decoration:${material?.underline?'underline':'none'}`;
}
function lessonMaterialMediaMarkup(material){
  const mediaType=material?.mediaType||'';
  const mediaUrl=String(material?.mediaUrl||'').trim();
  if(mediaType==='youtube'&&youtubeEmbedUrl(mediaUrl))return `<div class="lesson-material-youtube"><iframe src="${esc(youtubeEmbedUrl(mediaUrl))}" title="${esc(material.title||'Vídeo do YouTube')}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>`;
  if(mediaType==='image'&&mediaUrl)return `<img class="lesson-material-image" src="${esc(mediaUrl)}" alt="${esc(material.title||'Imagem da aula')}">`;
  if(mediaType==='video'&&mediaUrl)return `<video class="lesson-material-video-player" controls preload="metadata" src="${esc(mediaUrl)}"></video>`;
  return '';
}
function lessonMaterialsToHtml(materials=[]){
  return materials.map(material=>{const title=esc(material.title||'Conteúdo');const text=material.text?`<p>${esc(material.text).replace(/\n/g,'<br>')}</p>`:'';const table=material.type==='table'&&material.rows?.length?`<table><thead><tr>${material.rows[0].map(cell=>`<th>${esc(cell)}</th>`).join('')}</tr></thead><tbody>${material.rows.slice(1).map(row=>`<tr>${row.map(cell=>`<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`:'';return `<h2>${title}</h2>${text}${table}`;}).join('');
}
function lessonContentHtml(lesson){
  if(lesson?.contentHtml)return lesson.contentHtml;
  const exercise=lesson?.materials?.find(material=>/exercícios/i.test(material.title||''));
  return lessonMaterialsToHtml((lesson?.materials||[]).filter(material=>material!==exercise));
}
function lessonExerciseHtml(lesson){
  if(lesson?.exerciseHtml)return lesson.exerciseHtml;
  const exercise=lesson?.materials?.find(material=>/exercícios/i.test(material.title||''));
  return exercise?`<h2>${esc(exercise.title)}</h2><p>${esc(exercise.text||'').replace(/\n/g,'<br>')}</p>`:'';
}
function renderLessonExternalMedia(media){
  if(!media?.url)return '';
  const title=esc(media.title||'Material complementar');
  if(media.type==='youtube'&&youtubeEmbedUrl(media.url))return `<section class="lesson-external-media"><h3>${title}</h3><div class="lesson-material-youtube"><iframe src="${esc(youtubeEmbedUrl(media.url))}" title="${title}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div></section>`;
  if(media.type==='image')return `<section class="lesson-external-media"><h3>${title}</h3><img class="lesson-material-image" src="${esc(media.url)}" alt="${title}"></section>`;
  if(media.type==='video')return `<section class="lesson-external-media"><h3>${title}</h3><video class="lesson-material-video-player" controls preload="metadata" src="${esc(media.url)}"></video></section>`;
  return `<section class="lesson-external-media"><h3>${title}</h3><a class="lesson-material-link" href="${esc(media.url)}" target="_blank" rel="noopener">Abrir mídia ↗</a></section>`;
}
function renderLessonMaterials(lesson){
  if(!lesson.materials?.length)return '<p class="quiet-note">Esta aula ainda não possui materiais.</p>';
  return `<div class="lesson-material-list">${lesson.materials.map((material,index)=>{const style=lessonMaterialStyle(material);const youtube=youtubeEmbedUrl(material.url);const legacyMedia=!material.mediaType&&((material.type==='image'&&material.url)||(material.type==='video'&&material.url));return `<article class="lesson-material lesson-material-${esc(material.type)}"><div class="lesson-material-body"><div class="lesson-material-heading"><span class="lesson-material-index">${String(index+1).padStart(2,'0')}</span><strong style="${style}">${esc(material.title)}</strong></div>${material.text?`<p style="${style}">${esc(material.text)}</p>`:''}${material.type==='table'&&material.rows?.length?`<div class="lesson-note-table-wrap"><table class="lesson-note-table"><thead><tr>${material.rows[0].map(cell=>`<th>${esc(cell)}</th>`).join('')}</tr></thead><tbody>${material.rows.slice(1).map(row=>`<tr>${row.map(cell=>`<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:''}${legacyMedia?(material.type==='image'?`<img class="lesson-material-image" src="${esc(material.url)}" alt="${esc(material.title)}">`:`<video class="lesson-material-video-player" controls preload="metadata" src="${esc(material.url)}"></video>`):''}${material.mediaType?lessonMaterialMediaMarkup(material):''}${material.url&&!legacyMedia?(youtube?`<div class="lesson-material-youtube"><iframe src="${esc(youtube)}" title="${esc(material.title||'Vídeo do YouTube')}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>`:`<a class="lesson-material-link" href="${esc(material.url)}" target="_blank" rel="noopener">Abrir material <span aria-hidden="true">↗</span></a>`):''}</div></article>`;}).join('')}</div>`;
}
function renderLessonExercises(material){
  if(!material)return '';
  const lesson=lessons.find(item=>item.id===selectedLessonId),pendingReview=lesson?.progress?.submittedAt&&!lesson.progress.quizPassed?renderLessonReview(lesson):'',exerciseHtml=lessonExerciseHtml(lesson);
  return `<section class="lesson-exercises-card"><div class="lesson-section-heading"><div><p class="eyebrow">PRATIQUE ANTES DE RESPONDER</p><h2>Exercícios da aula</h2></div><span class="lesson-exercise-mark" aria-hidden="true">✓</span></div><div class="lesson-exercises-copy">${exerciseHtml||`<p style="${lessonMaterialStyle(material)}">${esc(material.text||'Revise os exercícios propostos antes de iniciar a prova teórica.')}</p>`}</div>${lessonMaterialMediaMarkup(material)}<p class="lesson-exercises-cta">Depois que estiver preparado, responda à prova teórica para confirmar o aprendizado.</p><button class="primary-button lesson-open-quiz" type="button" id="lesson-open-quiz">Responder Prova Teórica</button></section>${pendingReview}`;
}
function lessonPassingScore(lesson){return Number(lesson?.passingScore)|| (Number(lesson?.order)===1?85:90);}
function renderLessonReview(lesson){
  if(!lesson?.review?.length)return '';
  const next=lessons.find(item=>Number(item.order)===Number(lesson.order)+1);
  return `<section class="lesson-review-card"><div class="lesson-section-heading"><div><p class="eyebrow">CORREÇÃO DA PROVA</p><h2>Veja suas respostas</h2></div><span class="lesson-section-count">${lesson.review.filter(item=>item.isCorrect).length}/${lesson.review.length}</span></div><div class="lesson-review-list">${lesson.review.map((item,index)=>{const selected=item.selected===null||item.selected===undefined?'Não respondida':item.options[item.selected]||'Não respondida';const correct=item.options[item.correct]||'';return `<article class="lesson-review-item ${item.isCorrect?'is-correct':'is-wrong'}"><div class="lesson-review-status" aria-hidden="true">${item.isCorrect?'✓':'×'}</div><div><strong>${index+1}. ${esc(item.question)}</strong><span class="lesson-review-answer">Sua resposta: <b>${esc(selected)}</b></span>${item.isCorrect?'':'<span class="lesson-review-correct">Resposta correta: <b>'+esc(correct)+'</b></span>'}</div></article>`;}).join('')}</div>${lesson.progress?.completed&&next?`<button class="primary-button lesson-next-button" type="button" data-lesson-next="${esc(next.id)}">Ir para a próxima aula <span aria-hidden="true">→</span></button>`:''}</section>`;
}
function renderLessonQuizOverlay(lesson){
  return `<div class="lesson-quiz-overlay" id="lesson-quiz-overlay" role="dialog" aria-modal="true" aria-label="Prova teórica"><div class="lesson-quiz-dialog"><div class="lesson-quiz-dialog-head"><div><p class="eyebrow">AULA ${String(lesson.order).padStart(2,'0')} · PROVA TEÓRICA</p><h2>Confira o que você aprendeu</h2><p>Responda às ${lesson.quiz?.length||0} perguntas. É necessário alcançar ${lessonPassingScore(lesson)}% para aprovação.</p></div><button class="icon-button" type="button" id="lesson-quiz-close" aria-label="Fechar prova">×</button></div>${renderLessonQuiz(lesson)}</div></div>`;
}
function renderLessonQuiz(lesson){
  if(!lesson.quiz?.length)return '<p class="quiet-note">Esta aula ainda não possui quiz.</p>';
  if(isAdmin)return `<div class="lesson-quiz-preview"><h3>Quiz da aula</h3>${lesson.quiz.map((item,index)=>`<p><strong>${index+1}. ${esc(item.question)}</strong><br>${item.options.map((option,optionIndex)=>`${optionIndex+1}. ${esc(option)}`).join(' · ')}</p>`).join('')}</div>`;
  return `<form class="lesson-quiz" id="lesson-quiz-form" data-lesson-id="${esc(lesson.id)}"><h3>Quiz da aula</h3>${lesson.quiz.map((item,index)=>`<fieldset><legend>${index+1}. ${esc(item.question)}</legend>${item.options.map((option,optionIndex)=>`<label><input type="radio" name="lesson-answer-${index}" value="${optionIndex}" required><span>${esc(option)}</span></label>`).join('')}</fieldset>`).join('')}<p class="auth-error" id="lesson-quiz-error"></p><button class="primary-button" type="submit">Enviar respostas</button></form>`;
}
function renderLessonAdminProgress(lesson){
  const rows=lesson.progressByStudent||[];
  if(!rows.length)return '<p class="quiet-note">Nenhum aluno cadastrado ainda.</p>';
  return `<section class="lesson-progress-admin"><h3>Progresso dos alunos</h3>${rows.map(row=>{const progress=row.progress||{};const canApprove=lesson.requiresPractical&&progress.quizPassed&&!progress.practicalApproved;return `<div class="lesson-progress-row"><div><strong>${esc(row.user?.name||'Aluno')}</strong><small>${progress.quizPassed?`Quiz: ${progress.score}%`:'Quiz ainda não realizado'}${lesson.requiresPractical?(progress.practicalApproved?' · Prova prática liberada':' · Aguarda liberação prática'):''}</small></div>${canApprove?`<button class="secondary-button" type="button" data-lesson-approve="${esc(lesson.id)}" data-lesson-student="${esc(row.user.id)}">Liberar próxima aula</button>`:`<span class="lesson-progress-state">${progress.completed?'Concluída':'Bloqueada'}</span>`}</div>`;}).join('')}</section>`;
}
function renderLessonEditorBlock(material={},index=0,isExercise=false){
  const type=material.type||'text';
  const mediaType=material.mediaType||((type==='image'||type==='video')?'': '');
  const url=material.url||'';const mediaUrl=material.mediaUrl||'';
  const rows=(material.rows||[]).map(row=>row.join('|')).join('\n');
  return `<div class="lesson-editor-block ${isExercise?'is-exercise':''}" data-material-block data-exercise-block="${isExercise?'true':'false'}"><div class="lesson-editor-block-head"><span class="lesson-editor-block-number">${String(index+1).padStart(2,'0')}</span><input class="lesson-material-title" value="${esc(material.title||'Novo conteúdo')}" placeholder="Título do bloco" required><span class="lesson-editor-block-label">${isExercise?'Exercícios da aula':'Conteúdo'}</span><button class="icon-button lesson-block-remove" type="button" data-lesson-block-remove aria-label="Remover bloco">×</button></div><div class="lesson-editor-block-grid"><label>Tipo<select class="lesson-material-type"><option value="text" ${type==='text'?'selected':''}>Texto</option><option value="table" ${type==='table'?'selected':''}>Tabela</option><option value="pdf" ${type==='pdf'?'selected':''}>PDF / apostila</option><option value="image" ${type==='image'?'selected':''}>Imagem</option><option value="video" ${type==='video'?'selected':''}>Vídeo</option></select></label><label>Tamanho<input class="lesson-material-font-size" type="number" min="12" max="36" value="${esc(material.fontSize||18)}"></label><label class="lesson-format-toggle"><input class="lesson-material-bold" type="checkbox" ${material.bold?'checked':''}> Negrito</label><label class="lesson-format-toggle"><input class="lesson-material-underline" type="checkbox" ${material.underline?'checked':''}> Sublinhado</label></div><label>Texto / explicação<textarea class="lesson-material-text" rows="5" placeholder="Escreva o conteúdo desta parte da aula.">${esc(material.text||'')}</textarea><label>URL principal (PDF, imagem ou vídeo)<input class="lesson-material-url" value="${esc(url)}" placeholder="https://..."></label><div class="lesson-editor-media-row"><label>Mídia incorporada<select class="lesson-material-media-type"><option value="" ${!mediaType?'selected':''}>Sem mídia extra</option><option value="image" ${mediaType==='image'?'selected':''}>Imagem</option><option value="video" ${mediaType==='video'?'selected':''}>Vídeo</option><option value="youtube" ${mediaType==='youtube'?'selected':''}>YouTube</option></select></label><label class="lesson-media-url-field">URL da mídia / YouTube<input class="lesson-material-media-url" value="${esc(mediaUrl)}" placeholder="https://youtu.be/... ou https://..."></label></div><label class="lesson-table-rows-field">Linhas da tabela <small>Uma linha por registro, separada por | (ex.: Dó|C).</small><textarea class="lesson-material-rows" rows="4" placeholder="NOME|CIFRA">${esc(rows)}</textarea></label></div>`;
}
function renderLessonQuizEditorItem(item={},index=0){
  const options=Array.isArray(item.options)&&item.options.length?item.options:['',''];
  return `<div class="lesson-editor-quiz-row" data-quiz-row><div class="lesson-editor-quiz-head"><span>${String(index+1).padStart(2,'0')}</span><input class="lesson-quiz-question" value="${esc(item.question||'')}" placeholder="Pergunta do quiz" required><button class="icon-button lesson-quiz-remove" type="button" data-quiz-remove aria-label="Remover pergunta">×</button></div><div class="lesson-quiz-options">${options.map((option,optionIndex)=>`<input class="lesson-quiz-option" value="${esc(option)}" placeholder="Alternativa ${optionIndex+1}" required>`).join('')}<button class="secondary-button lesson-add-option" type="button" data-quiz-add-option>+ alternativa</button></div><label class="lesson-quiz-answer-label">Resposta correta<select class="lesson-quiz-answer">${options.map((_,optionIndex)=>`<option value="${optionIndex}" ${Number(item.answer)===optionIndex?'selected':''}>Alternativa ${optionIndex+1}</option>`).join('')}</select></label></div>`;
}
function renderLessonEditorLegacy(lesson=null){
  const allMaterials=lesson?.materials||[],exerciseIndex=allMaterials.findIndex(item=>/exercícios/i.test(item.title||''));
  const content=lesson?.contentHtml||lessonMaterialsToHtml(allMaterials.filter((_,index)=>index!==exerciseIndex));
  const exercise=lesson?.exerciseHtml||lessonExerciseHtml(lesson)||'<h2>Exercícios da aula</h2><p>Escreva aqui os exercícios e orientações para o aluno.</p>';
  const instrument=lesson?.order===1?'comum':lesson?.instrument||lessonAdminInstrument||currentUser?.studentInstrument||'violao',media=lesson?.externalMedia||{},storedInstrument=lesson?.instrument||lessonAdminInstrument||'violao';
  return `<dialog id="lesson-editor-dialog" class="dialog lesson-editor-dialog" open><form id="lesson-editor-form" data-lesson-id="${esc(lesson?.id||'')}"><div class="dialog-head"><div><p class="eyebrow">ADMINISTRAÇÃO DE AULAS</p><h2>${lesson?'Editar aula':'Nova aula'}</h2><p class="dialog-subtitle">Edite a aula em sequência. Selecione um trecho para formatar ou dê duplo clique no texto para inserir mídia.</p></div><button class="icon-button" type="button" id="lesson-editor-close">×</button></div><div class="lesson-editor-meta-grid"><label class="form-label">Instrumento<select id="lesson-instrument">${studentInstrumentOptions.map(option=>`<option value="${esc(option)}" ${instrument===option?'selected':''}>${esc(studentInstrumentLabels[option]||option)}</option>`).join('')}</select></label><label class="form-label">Ordem<input id="lesson-order" type="number" min="1" value="${esc(lesson?.order||lessons.length+1)}" required></label></div><label class="form-label">Título da aula<input id="lesson-title" value="${esc(lesson?.title||'')}" placeholder="Ex.: Fundamentos do ritmo" required></label><label class="form-label">Descrição e objetivo<textarea id="lesson-description" rows="2" placeholder="Explique o que o aluno aprenderá.">${esc(lesson?.description||'')}</textarea></label><label class="lesson-check"><input id="lesson-practical" type="checkbox" ${lesson?.requiresPractical?'checked':''}><span>Exige aprovação de prova prática presencial para liberar a próxima aula</span></label><div class="lesson-editor-external"><div><p class="eyebrow">MÍDIA COMPLEMENTAR</p><h3>Link ou arquivo fora do texto</h3><p>Esse material aparece ao final do conteúdo da aula.</p></div><div class="lesson-editor-external-grid"><label>Tipo<select id="lesson-external-media-type"><option value="" ${!media.type?'selected':''}>Nenhum</option><option value="youtube" ${media.type==='youtube'?'selected':''}>YouTube</option><option value="image" ${media.type==='image'?'selected':''}>Imagem</option><option value="video" ${media.type==='video'?'selected':''}>Vídeo</option></select></label><label>Título<input id="lesson-external-media-title" value="${esc(media.title||'')}" placeholder="Material complementar"></label><label class="lesson-external-url">Link<input id="lesson-external-media-url" value="${esc(media.url||'')}" placeholder="https://youtube.com/watch?v=..."></label><label class="lesson-external-file">Arquivo<input id="lesson-external-media-file" type="file" accept="image/*,video/*"></label></div></div><div class="lesson-rich-editor-layout"><aside class="lesson-editor-toolbar" aria-label="Formatação do texto"><strong>Formatar seleção</strong><label>Tamanho<select id="lesson-inline-size"><option value="14">Pequeno</option><option value="18" selected>Normal</option><option value="24">Grande</option><option value="30">Título</option></select></label><div class="lesson-toolbar-buttons"><button type="button" data-editor-command="bold"><b>B</b></button><button type="button" data-editor-command="italic"><i>I</i></button><button type="button" data-editor-command="underline"><u>U</u></button><label class="lesson-color-picker" title="Cor do texto"><span>Cor</span><input id="lesson-inline-color" type="color" value="#0e9591"></label></div><button class="secondary-button" type="button" data-editor-insert="media">＋ Adicionar mídia</button><small>Selecione um trecho e use as ferramentas. Duplo clique no texto abre o inseridor de mídia.</small></aside><div class="lesson-rich-editor-canvas"><div id="lesson-content-editor" class="lesson-content-editor" contenteditable="true" spellcheck="true" data-editor-surface="content">${content}</div><section class="lesson-editor-exercise-surface"><div class="lesson-editor-surface-heading"><span>EXERCÍCIOS DA AULA</span><small>Também editável</small></div><div id="lesson-exercise-editor" class="lesson-content-editor" contenteditable="true" spellcheck="true" data-editor-surface="exercise">${exercise}</div></section></div></div><div id="lesson-media-popover" class="lesson-media-popover" hidden><div class="lesson-media-popover-head"><strong>Adicionar mídia</strong><button type="button" class="icon-button" data-lesson-media-close>×</button></div><label>Tipo<select id="lesson-inline-media-type"><option value="image">Imagem</option><option value="video">Vídeo</option><option value="youtube">YouTube</option></select></label><label>URL opcional<input id="lesson-inline-media-url" placeholder="https://..."></label><label>Ou arquivo do computador<input id="lesson-inline-media-file" type="file" accept="image/*,video/*"></label><p class="auth-error" id="lesson-media-error"></p><div class="dialog-actions"><button class="secondary-button" type="button" data-lesson-media-close>Cancelar</button><button class="primary-button" type="button" data-lesson-media-submit>Inserir mídia</button></div></div><div class="lesson-editor-section-head"><div><p class="eyebrow">PROVA TEÓRICA</p><h3>Perguntas e alternativas</h3></div><button class="secondary-button" type="button" data-quiz-add>+ Adicionar pergunta</button></div><div class="lesson-editor-quiz-list">${(lesson?.quiz||[]).map((item,index)=>renderLessonQuizEditorItem(item,index)).join('')||renderLessonQuizEditorItem({},0)}</div><p class="lesson-editor-help">As formatações e conteúdos são salvos junto com a aula. Vídeos do YouTube ficam incorporados quando houver internet.</p><p class="auth-error" id="lesson-editor-error"></p><div class="dialog-actions"><button class="secondary-button" type="button" id="lesson-editor-cancel">Cancelar</button><button class="primary-button" type="submit">Salvar aula</button></div></form></dialog>`;
}
// Versão simplificada do editor: a declaração posterior substitui a versão legada acima.
function renderLessonEditor(lesson=null){
  const allMaterials=lesson?.materials||[],exerciseIndex=allMaterials.findIndex(item=>/exercícios/i.test(item.title||''));
  const content=lesson?.contentHtml||lessonMaterialsToHtml(allMaterials.filter((_,index)=>index!==exerciseIndex));
  const exercise=lesson?.exerciseHtml||lessonExerciseHtml(lesson)||'<h2>Exercícios da aula</h2><p>Escreva aqui os exercícios e orientações para o aluno.</p>';
  const instrument=lesson?.order===1?'comum':lesson?.instrument||lessonAdminInstrument||currentUser?.studentInstrument||'violao',media=lesson?.externalMedia||{},storedInstrument=lesson?.instrument||lessonAdminInstrument||'violao';
  const sizeOptions=[12,14,18,20,24,28,32,36,40,44,48,52,56,60].map(size=>`<option value="${size}" ${size===18?'selected':''}>${size}px</option>`).join('');
  return `<dialog id="lesson-editor-dialog" class="dialog lesson-editor-dialog" open><form id="lesson-editor-form" data-lesson-id="${esc(lesson?.id||'')}"><input type="hidden" id="lesson-instrument" value="${esc(storedInstrument)}"><div class="dialog-head"><div><p class="eyebrow">ADMINISTRAÇÃO DE AULAS</p><h2>${lesson?'Editar aula':'Nova aula'}</h2><p class="dialog-subtitle">Instrumento em edição: <strong>${esc(instrument==='comum'?'Aula comum':lessonInstrumentLabel(instrument))}</strong>. Selecione um trecho para formatar ou dê duplo clique no texto para inserir mídia.</p></div><button class="icon-button" type="button" id="lesson-editor-close">×</button></div><div class="lesson-editor-meta-grid"><div class="lesson-editor-context"><span>Instrumento selecionado</span><strong>${esc(instrument==='comum'?'Comum · Violão, Piano e Contrabaixo':lessonInstrumentLabel(instrument))}</strong></div><label class="form-label">Ordem<input id="lesson-order" type="number" min="1" value="${esc(lesson?.order||lessons.length+1)}" required></label></div><label class="form-label">Título da aula<input id="lesson-title" value="${esc(lesson?.title||'')}" placeholder="Ex.: Fundamentos do ritmo" required></label><label class="form-label">Descrição e objetivo<textarea id="lesson-description" rows="2" placeholder="Explique o que o aluno aprenderá.">${esc(lesson?.description||'')}</textarea></label><label class="lesson-check"><input id="lesson-practical" type="checkbox" ${lesson?.requiresPractical?'checked':''}><span>Exige aprovação de prova prática presencial para liberar a próxima aula</span></label><div class="lesson-editor-external"><div><p class="eyebrow">MÍDIA COMPLEMENTAR</p><h3>Link ou arquivo fora do texto</h3><p>Esse material aparece ao final do conteúdo da aula.</p></div><div class="lesson-editor-external-grid"><label>Tipo<select id="lesson-external-media-type"><option value="" ${!media.type?'selected':''}>Nenhum</option><option value="youtube" ${media.type==='youtube'?'selected':''}>YouTube</option><option value="image" ${media.type==='image'?'selected':''}>Imagem</option><option value="video" ${media.type==='video'?'selected':''}>Vídeo</option></select></label><label>Título<input id="lesson-external-media-title" value="${esc(media.title||'')}" placeholder="Material complementar"></label><label class="lesson-external-url">Link<input id="lesson-external-media-url" value="${esc(media.url||'')}" placeholder="https://youtube.com/watch?v=..."></label><label class="lesson-external-file">Arquivo<input id="lesson-external-media-file" type="file" accept="image/*,video/*"></label></div></div><div class="lesson-rich-editor-layout"><aside class="lesson-editor-toolbar" aria-label="Formatação do texto"><strong>Formatar seleção</strong><label>Tamanho<select id="lesson-inline-size">${sizeOptions}</select></label><div class="lesson-toolbar-buttons"><button type="button" data-editor-command="bold"><b>B</b></button><button type="button" data-editor-command="italic"><i>I</i></button><button type="button" data-editor-command="underline"><u>U</u></button><label class="lesson-color-picker" title="Cor do texto"><span>Cor</span><input id="lesson-inline-color" type="color" value="#0e9591"></label></div><button class="secondary-button" type="button" data-editor-insert="media">＋ Adicionar mídia</button><small>Selecione um trecho e use as ferramentas. Duplo clique no texto abre o inseridor de mídia.</small></aside><div class="lesson-rich-editor-canvas"><div id="lesson-content-editor" class="lesson-content-editor" contenteditable="true" spellcheck="true" data-editor-surface="content">${content}</div><section class="lesson-editor-exercise-surface"><div class="lesson-editor-surface-heading"><span>EXERCÍCIOS DA AULA</span><small>Também editável</small></div><div id="lesson-exercise-editor" class="lesson-content-editor" contenteditable="true" spellcheck="true" data-editor-surface="exercise">${exercise}</div></section></div></div><div id="lesson-media-popover" class="lesson-media-popover" hidden><div class="lesson-media-popover-head"><strong>Adicionar mídia</strong><button type="button" class="icon-button" data-lesson-media-close>×</button></div><label>Tipo<select id="lesson-inline-media-type"><option value="image">Imagem</option><option value="video">Vídeo</option><option value="youtube">YouTube</option></select></label><label>URL opcional<input id="lesson-inline-media-url" placeholder="https://..."></label><label>Ou arquivo do computador<input id="lesson-inline-media-file" type="file" accept="image/*,video/*"></label><p class="auth-error" id="lesson-media-error"></p><div class="dialog-actions"><button class="secondary-button" type="button" data-lesson-media-close>Cancelar</button><button class="primary-button" type="button" data-lesson-media-submit>Inserir mídia</button></div></div><div class="lesson-editor-section-head"><div><p class="eyebrow">PROVA TEÓRICA</p><h3>Perguntas e alternativas</h3></div><button class="secondary-button" type="button" data-quiz-add>+ Adicionar pergunta</button></div><div class="lesson-editor-quiz-list">${(lesson?.quiz||[]).map((item,index)=>renderLessonQuizEditorItem(item,index)).join('')||renderLessonQuizEditorItem({},0)}</div><p class="lesson-editor-help">As formatações e conteúdos são salvos junto com a aula. Vídeos do YouTube ficam incorporados quando houver internet.</p><p class="auth-error" id="lesson-editor-error"></p><div class="dialog-actions"><button class="secondary-button" type="button" id="lesson-editor-cancel">Cancelar</button><button class="primary-button" type="submit">Salvar aula</button></div></form></dialog>`;
}
function saveLessonSelection(){const selection=window.getSelection();if(!selection?.rangeCount)return;const range=selection.getRangeAt(0);const surface=range.commonAncestorContainer.parentElement?.closest?.('[data-editor-surface]');if(surface)lessonEditorSelectionRange=range.cloneRange();}
function restoreLessonSelection(){if(!lessonEditorSelectionRange)return;const selection=window.getSelection();selection.removeAllRanges();selection.addRange(lessonEditorSelectionRange);}
function applyLessonSelectionSize(size){restoreLessonSelection();const selection=window.getSelection();if(!selection?.rangeCount||selection.isCollapsed)return;const range=selection.getRangeAt(0),surface=range.commonAncestorContainer.parentElement?.closest?.('[data-editor-surface]');if(!surface)return;const fragment=range.extractContents(),span=document.createElement('span');span.style.fontSize=`${Math.max(12,Math.min(60,Number(size)||18))}px`;span.appendChild(fragment);range.insertNode(span);selection.removeAllRanges();const next=document.createRange();next.selectNodeContents(span);selection.addRange(next);lessonEditorSelectionRange=next.cloneRange();}
function lessonEditorSurface(){return document.activeElement?.closest?.('[data-editor-surface]')||document.querySelector('[data-editor-surface="content"]');}
function lessonExternalMediaPayload(){return {type:document.querySelector('#lesson-external-media-type')?.value||'',title:document.querySelector('#lesson-external-media-title')?.value.trim()||'',url:document.querySelector('#lesson-external-media-url')?.value.trim()||''};}
function lessonEditorHtml(id){return document.querySelector(`#${id}`)?.innerHTML||'';}
async function uploadLessonMediaFile(file){if(!file)return null;const direct=await directUpload(file,'lessons');let body;if(direct)body=JSON.stringify(direct);else{body=new FormData();body.append('media',file);}const response=await fetch('/api/admin/lessons/media',direct?{method:'POST',headers:{'Content-Type':'application/json'},body}:{method:'POST',body});const result=await apiResult(response);if(!response.ok)throw new Error(result.error||'Não foi possível enviar a mídia.');return result;}
function collectLessonMaterialsFromEditor(){return [...document.querySelectorAll('[data-material-block]')].map(block=>{const type=block.querySelector('.lesson-material-type')?.value||'text';const url=block.querySelector('.lesson-material-url')?.value.trim()||'';const mediaType=block.querySelector('.lesson-material-media-type')?.value||'';const mediaUrl=block.querySelector('.lesson-material-media-url')?.value.trim()||'';const rows=String(block.querySelector('.lesson-material-rows')?.value||'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>line.split('|').map(cell=>cell.trim())).filter(row=>row.length>=2);return {type,title:block.querySelector('.lesson-material-title')?.value.trim()||'Material',url,text:block.querySelector('.lesson-material-text')?.value.trim()||'',fontSize:Number(block.querySelector('.lesson-material-font-size')?.value)||18,bold:Boolean(block.querySelector('.lesson-material-bold')?.checked),underline:Boolean(block.querySelector('.lesson-material-underline')?.checked),mediaType,mediaUrl,rows:type==='table'?rows:[]};}).filter(item=>item.title&&(item.text||item.url||item.mediaUrl||item.rows.length));}
function collectLessonQuizFromEditor(){return [...document.querySelectorAll('[data-quiz-row]')].map(row=>{const options=[...row.querySelectorAll('.lesson-quiz-option')].map(input=>input.value.trim()).filter(Boolean);return {question:row.querySelector('.lesson-quiz-question')?.value.trim()||'',options,answer:Number(row.querySelector('.lesson-quiz-answer')?.value)||0};}).filter(item=>item.question&&item.options.length>=2);}
function parseLessonMaterialsInput(value){return String(value||'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>{const [type='text',title='Material',url='',...rest]=line.split('|'),raw=rest.join('|');if(type==='table')return {type,title,url,rows:raw.split(';').map(row=>row.split(',').map(cell=>cell.trim())).filter(row=>row.length>=2)};return {type,title,url,text:raw};});}
function parseLessonQuizInput(value){return String(value||'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>{const parts=line.split('|'),answerPart=parts.findIndex(item=>/^resposta\s*=/i.test(item));const answer=answerPart>=0?Math.max(0,Number(parts[answerPart].split('=')[1])-1):0;const values=answerPart>=0?parts.filter((_,index)=>index!==answerPart):parts;return {question:values.shift()||'',options:values,answer}});}
function renderLessonsPageBase(){
  const selected=lessons.find(lesson=>lesson.id===selectedLessonId);
  if(selected){
    const locked=selected.unlocked===false;
    const exercise=selected.materials?.find(material=>/exercícios/i.test(material.title))|| (selected.exerciseHtml?{title:'Exercícios da aula',text:''}:null);
    const studyMaterials={...selected,materials:(selected.materials||[]).filter(material=>material!==exercise)};
    const quizOpen=activeLessonQuizId===selected.id;
    return `<section class="lessons-page lesson-detail-page ${quizOpen?'quiz-open':''}"><button class="secondary-button lesson-back" id="lessons-back"><span aria-hidden="true">←</span> Voltar às aulas</button><div class="lesson-detail-hero"><div class="lesson-hero-art"><img src="${lessonInstrumentIcon(selected.instrument)}" alt=""><span>${String(selected.order).padStart(2,'0')}</span></div><div class="lesson-detail-heading"><p class="eyebrow">AULA ${String(selected.order).padStart(2,'0')} · ${esc(lessonInstrumentLabel(selected.instrument))}</p><h1 class="page-title">${esc(selected.title)}</h1><p class="page-intro">${esc(selected.description||'Estude o material e responda ao quiz para continuar.')}</p><div class="lesson-detail-meta"><span>${studyMaterials.materials?.length||0} conteúdos</span><span>${selected.quiz?.length||0} perguntas</span><span class="lesson-pass-mark">Aprovação: ${lessonPassingScore(selected)}%</span>${selected.requiresPractical?'<span class="lesson-practical-tag">Inclui prática</span>':''}</div></div></div>${locked?'<div class="lesson-locked-message"><span class="lesson-lock-mark">🔒</span><div><strong>Esta aula está bloqueada</strong><span>Conclua a aula anterior para desbloquear este conteúdo.</span></div></div>':`<section class="lesson-materials-card"><div class="lesson-section-heading"><div><p class="eyebrow">ESTUDE COM CALMA</p><h2>Conteúdo da aula</h2></div><span class="lesson-section-count">${studyMaterials.materials?.length||0}</span></div>${selected.contentHtml?`<div class="lesson-rich-content">${selected.contentHtml}</div>`:renderLessonMaterials(studyMaterials)}${renderLessonExternalMedia(selected.externalMedia)}</section>${renderLessonExercises(exercise)}${selected.progress?.quizPassed?`<section class="lesson-result-card"><div class="lesson-result ${selected.progress.completed?'passed':'awaiting'}"><strong>Resultado anterior: ${selected.progress.score}%</strong><span>${selected.progress.completed?'Aula concluída.':'Quiz aprovado; aguarde a liberação da prova prática.'}</span></div><button class="secondary-button lesson-open-quiz" type="button" id="lesson-open-quiz">Refazer prova teórica</button></section>${renderLessonReview(selected)}`:''}`}${isAdmin?renderLessonAdminProgress(selected):''}${quizOpen?renderLessonQuizOverlay(selected):''}</section>`;
  }
  const editor=editingLessonId==='new'?renderLessonEditor():editingLessonId?renderLessonEditor(lessons.find(item=>item.id===editingLessonId)):'';
  const instrument=isAdmin?lessonAdminInstrument:(currentUser?.studentInstrument||lessons[0]?.instrument||'violao');
  return `<section class="lessons-page"><div class="lessons-heading"><div><p class="eyebrow">TRILHA DE APRENDIZADO</p><h1 class="page-title">Aulas de ${esc(lessonInstrumentLabel(instrument))}</h1><p class="page-intro">Uma jornada em etapas: estude, pratique e avance quando dominar cada fundamento.</p></div><div class="lessons-heading-actions"><span class="lesson-path-chip"><img src="${lessonInstrumentIcon(instrument)}" alt="">${esc(lessonInstrumentLabel(instrument))} · ${lessons.length} aulas</span>${isAdmin?`<button class="primary-button" id="new-lesson">+ Nova aula</button>`:''}</div></div><div class="lesson-list">${lessons.map(lesson=>`<article class="lesson-card ${lesson.unlocked===false?'locked':''}"><button class="lesson-card-open" type="button" data-lesson-open="${esc(lesson.id)}"><span class="lesson-card-cover"><img src="${lessonInstrumentIcon(lesson.instrument)}" alt=""><b>${String(lesson.order).padStart(2,'0')}</b></span><span class="lesson-card-content"><span class="lesson-card-kicker">${lesson.unlocked===false?'Bloqueada':`Aula ${esc(lesson.order)}`} · ${esc(lessonInstrumentLabel(lesson.instrument))}</span><strong>${esc(lesson.title)}</strong><small>${esc(lesson.description||'Conteúdo introdutório')}</small>${lesson.progress?.quizPassed?`<em class="lesson-card-progress ${lesson.progress.completed?'is-complete':''}">${lesson.progress.completed?'Concluída':`Quiz: ${lesson.progress.score}%`}</em>`:''}</button>${isAdmin?`<span class="lesson-admin-actions"><button class="icon-button" type="button" data-lesson-edit="${esc(lesson.id)}" aria-label="Editar aula">✎</button><button class="icon-button lesson-delete" type="button" data-lesson-delete="${esc(lesson.id)}" aria-label="Excluir aula">×</button></span>`:lesson.unlocked===false?'<span class="lesson-arrow lesson-lock-icon">🔒</span>':'<span class="lesson-arrow">→</span>'}</article>`).join('')||'<div class="empty-list"><strong>Nenhuma aula cadastrada ainda.</strong><span>O administrador poderá criar a primeira aula.</span></div>'}</div>${editor}</section>`;
}

// Para administradores, a lista é contextualizada pelo instrumento selecionado;
// a primeira aula permanece visível para todos como conteúdo comum.
function renderLessonsPage(){
  if(!isAdmin||selectedLessonId)return renderLessonsPageBase();
  const allLessons=lessons,visibleLessons=allLessons.filter(lesson=>Number(lesson.order)===1||lesson.instrument===lessonAdminInstrument);
  lessons=visibleLessons;
  let html=renderLessonsPageBase();
  lessons=allLessons;
  const picker=`<label class="lesson-admin-instrument-picker"><span>Editar aulas de</span><select id="lesson-admin-instrument">${studentInstrumentOptions.map(([value,label])=>`<option value="${esc(value)}" ${lessonAdminInstrument===value?'selected':''}>${esc(label)}</option>`).join('')}</select></label>`;
  html=html.replace('<div class="lessons-heading-actions">',`<div class="lessons-heading-actions">${picker}`);
  return html;
}

function serviceDateObject(value){return new Date(`${value}T12:00:00`);}
function serviceDateLabel(value){return new Intl.DateTimeFormat('pt-BR',{weekday:'long',day:'2-digit',month:'long',year:'numeric'}).format(serviceDateObject(value));}
function serviceDay(value){return new Intl.DateTimeFormat('pt-BR',{day:'2-digit'}).format(serviceDateObject(value));}
function serviceMonth(value){return new Intl.DateTimeFormat('pt-BR',{month:'short'}).format(serviceDateObject(value)).replace('.','').toUpperCase();}
function serviceWeekday(value){return new Intl.DateTimeFormat('pt-BR',{weekday:'long'}).format(serviceDateObject(value));}
function serviceCountdown(value){
  const today=new Date();today.setHours(0,0,0,0);const target=new Date(`${value}T00:00:00`);const days=Math.round((target-today)/86400000);
  if(days<0)return 'encerrado';if(days===0)return 'hoje';if(days===1)return 'amanhã';if(days<7)return `daqui a ${days} dias`;if(days<14)return 'daqui a 1 semana';return `daqui a ${Math.ceil(days/7)} semanas`;
}
function serviceDateTimeLabel(value){return value?new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(value)):'A definir';}
function defaultSongKey(song){return originalKeyFromFirstPhrase(song,song?.originalKey||'C');}
function serviceSongKey(event,song){
  const configured=event?.songKeys?.[song?.id];
  return keys.includes(configured)?configured:defaultSongKey(song);
}
function serviceSongCategory(event,songId){return serviceSongCategoryLabels[event?.songCategories?.[songId]]||serviceSongCategoryLabels.cult;}
const serviceSlots=[
  ['teclado','/icons/instruments/keyboard.png','Teclado'],['violao','/icons/instruments/acoustic-guitar.png','Violão'],['guitarra','/icons/instruments/electric-guitar.png','Guitarra'],['baixo','/icons/instruments/bass.png','Baixo'],
  ['bateria','/icons/instruments/drums.png','Bateria'],['apoio1','/icons/instruments/microphone.png','Apoio vocal 1'],['apoio2','/icons/instruments/microphone.png','Apoio vocal 2'],
];
function personInitials(person){return String(person?.name||'?').split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase();}
function renderPersonAvatar(person,extra=''){
  return person?.photoUrl?`<span class="person-avatar ${extra}"><img src="${esc(person.photoUrl)}" alt="Foto de ${esc(person.name)}"></span>`:`<span class="person-avatar ${extra}" aria-label="${person?esc(person.name):'Vaga disponível'}">${person?esc(personInitials(person)):'?'}</span>`;
}
function servicePeople(event){
  const people=[event.minister,...Object.values(event.team||{})].filter(Boolean),seen=new Set();
  return people.filter(person=>!seen.has(person.id)&&seen.add(person.id));
}
function serviceConfirmedPeople(event){
  const absentIds=new Set(Object.values(event.attendance||{}).filter(item=>item?.status==='absent'&&item.user).map(item=>item.user.id));
  const people=[...Object.values(event.team||{}),...Object.values(event.attendance||{}).filter(item=>item?.status==='confirmed'&&item.user).map(item=>item.user)],seen=new Set();
  return people.filter(person=>person&&!absentIds.has(person.id)&&!seen.has(person.id)&&seen.add(person.id));
}
function renderConfirmedPeople(event){
  const people=serviceConfirmedPeople(event);
  if(!people.length)return '';
  return `<div class="confirmed-attendees" aria-label="Pessoas confirmadas"><div class="confirmed-avatar-stack">${people.map(person=>renderPersonAvatar(person,'confirmed-avatar')).join('')}</div><span>${people.map(person=>esc(String(person.name||'').trim().split(/\s+/)[0])).join(', ')}</span></div>`;
}
function renderServiceTeamPreview(event){
  return `<div class="service-card-team-preview" aria-label="Escala de instrumentos">${serviceSlots.map(([slot,icon,label])=>{
    const person=event.team?.[slot];
    const firstName=person?String(person.name||'').trim().split(/\s+/)[0]:'';
    return `<div class="service-card-role ${person?'filled':'empty'}" aria-label="${esc(label)}: ${person?esc(person.name):'vaga disponível'}" title="${esc(label)}"><span class="service-card-role-icon" aria-hidden="true"><img src="${icon}" alt=""></span><strong class="service-card-role-name">${firstName?esc(firstName):'&nbsp;'}</strong></div>`;
  }).join('')}</div>`;
}
function renderServiceTeam(event){
  const absence=event.attendance?.[currentUser?.id]?.status==='absent';
  const absenceInteractive=!event.archived&&Boolean(currentUser);
  const absentPeople=Object.values(event.attendance||{}).filter(item=>item?.status==='absent'&&item.user).map(item=>item.user);
  return `<div class="service-team-grid">${serviceSlots.map(([slot,icon,label])=>{
    const person=event.team?.[slot],mine=person?.id===currentUser?.id;
    const interactive=!event.archived&&(!person||mine);
    return `<button class="service-team-slot ${person?'filled':''} ${mine?'mine':''}" type="button" ${interactive?`data-service-assignment="${esc(slot)}" data-service-id="${esc(event.id)}"`:''} ${interactive?'':'disabled'}><span class="service-team-icon" aria-hidden="true"><img src="${icon}" alt=""></span><span><strong>${esc(label)}</strong><small>${person?esc(person.name):event.archived?'Não preenchido':'Vaga disponível'}</small></span>${!event.archived?(mine?'<em>Toque para liberar</em>':!person?'<em>Quero tocar</em>':''):''}</button>`;
  }).join('')}<button class="service-team-slot service-absence-slot ${absence?'mine active':''}" type="button" ${absenceInteractive?`data-attendance="absent" data-service-id="${esc(event.id)}"`:''} ${absenceInteractive?'':'disabled'}><span class="service-team-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 10.4-6.1M17 15l5 5m0-5-5 5"/></svg></span><span><strong>Ausência</strong><small>${absence?'Você não poderá participar':event.archived?'Não informado':'Marcar indisponibilidade'}</small></span>${absentPeople.length?`<span class="service-absence-avatars" aria-label="Pessoas ausentes">${absentPeople.map(person=>`<span title="${esc(person.name)}">${renderPersonAvatar(person)}</span>`).join('')}</span>`:''}${!event.archived?`<em>${absence?'Toque para remover':'Não poderei participar'}</em>`:''}</button></div>`;
}
function renderServiceSongs(event){
  if(!event.songIds.length)return '<div class="empty-list compact"><strong>As músicas ainda não foram definidas.</strong></div>';
  const manageable=canManageEventSongs(event)&&!event.archived;
  return `<ol class="service-song-list">${event.songIds.map((id,index)=>{const song=songs.find(item=>item.id===id);if(!song)return '';const key=serviceSongKey(event,song),categoryValue=event?.songCategories?.[id]||'cult',category=serviceSongCategory(event,id),hasLyrics=Boolean(String(song.text||'').trim()),hasChords=Boolean(song.chords?.length),hasAudio=Boolean(song.audio?.url);return `<li class="service-song-row ${manageable?'reorderable-row':''}" ${manageable?`data-service-sort-song="${esc(id)}"`:''}><span class="service-song-position">${index+1}ª</span><button class="service-song-open" data-song="${esc(id)}" data-service-id="${esc(event.id)}" data-service-key="${esc(key)}"><strong class="service-song-title">${esc(song.title)}</strong><small>${esc(song.artist||song.author||'Biblioteca HOUSE')}</small><span>Versão: Original · Tom: ${esc(key)}</span>${event.type==='cult'?`<em class="service-song-category category-${esc(categoryValue)}">${esc(category)}</em>`:''}</button><span class="service-song-assets" aria-label="Conteúdo disponível"><i class="asset-lyrics ${hasLyrics?'available':''}" title="${hasLyrics?'Possui letra':'Sem letra'}"><b>A</b><small>Letra</small></i><i class="asset-chords ${hasChords?'available':''}" title="${hasChords?'Possui cifras':'Sem cifras'}"><b>♫</b><small>Cifra</small></i><i class="asset-audio ${hasAudio?'available':''}" title="${hasAudio?'Possui áudio':'Sem áudio'}"><b>▶</b><small>Áudio</small></i></span>${manageable?`<span class="drag-handle" aria-hidden="true">${dragHandleIcon()}</span>`:''}</li>`;}).join('')}</ol>`;
}

function renderServiceChat(event){
  if(!event.chat?.canAccess)return '<div class="service-chat-locked"><img src="/icons/chat.svg" alt=""><strong>Chat restrito</strong><p>Inscreva-se em uma função deste culto para conversar com o ministro e os demais músicos.</p></div>';
  const messages=event.chat.messages||[],meeting=event.type==="meeting";
  return '<section class="service-chat '+(meeting?'meeting-chat':'')+'"><div class="service-chat-head '+(meeting?'meeting-chat-bar':'')+'"><span><img src="/icons/chat.svg" alt=""> Chat</span><button class="icon-button service-chat-refresh" type="button" data-refresh-service-chat="'+esc(event.id)+'" aria-label="Atualizar chat">↻</button></div><div class="service-chat-messages">'+(messages.length?messages.map(message=>{const sender=message.user||{id:message.userId,name:message.userName||"Membro"};return '<article class="service-chat-message '+(String(sender.id)===String(currentUser?.id)?'mine':'')+'"><header class="message-author">'+renderPersonAvatar(sender)+'<span><strong>'+esc(sender.name||message.userName||"Membro")+'</strong><time>'+esc(new Date(message.createdAt).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"}))+'</time></span></header><p>'+esc(message.text)+'</p></article>';}).join(''):'<p class="empty-state">Nenhuma mensagem ainda.</p>')+'</div><form class="service-chat-form" data-service-chat-form="'+esc(event.id)+'" data-service-chat-type="'+(meeting?'meeting':'service')+'"><textarea name="text" rows="3" maxlength="1000" placeholder="Escreva uma mensagem..."></textarea><button class="primary-button" type="submit">Enviar</button></form></section>';
}

function renderServiceCard(event){
  const meeting=event.type==="meeting",rehearsal=event.type==="rehearsal";
  const open=String(openServiceId)===String(event.id),tab=serviceDetailTabs.get(String(event.id))||"songs";
  const panel=meeting?renderServiceChat(event):tab==="team"?renderServiceTeam(event):tab==="chat"?renderServiceChat(event):renderServiceSongs(event);
  const confirmedPeople=serviceConfirmedPeople(event);
  const summary=meeting?'<div class="service-summary-grid"><span>◐ <strong>'+esc(serviceWeekday(event.date))+'</strong></span><span>▣ <strong>'+esc(fmtDate(event.date+"T12:00:00"))+'</strong></span><span>◷ <strong>'+esc(event.serviceTime||"Horário a definir")+'</strong></span></div>'+(event.description?'<p class="service-meeting-description">'+esc(event.description)+'</p>':""):'<div class="service-summary-grid"><span>◐ <strong>'+esc(serviceWeekday(event.date))+'</strong></span><span>▣ <strong>'+esc(fmtDate(event.date+"T12:00:00"))+'</strong></span><span>◷ <strong>'+esc(event.serviceTime||"Horário a definir")+'</strong></span><span>⌛ <strong>'+esc(serviceCountdown(event.date))+'</strong></span><span>✓ <strong>'+confirmedPeople.length+" participante"+(confirmedPeople.length===1?"":"s")+'</strong></span>'+(rehearsal?"":'<span>Ensaio <strong>'+esc(serviceDateTimeLabel(event.rehearsalAt))+'</strong></span>')+'</div>'+renderConfirmedPeople(event);
  const typeClass=meeting?"meeting":rehearsal?"rehearsal":"cult",title=meeting?"Reunião dos Tangedores":rehearsal?"Ensaio":"Culto",time=event.serviceTime||(rehearsal?"19:30":"18:00");
  let copy=meeting?'<p class="service-meeting-description">'+esc(event.description||"")+'</p>':rehearsal?'<p>'+esc(event.description||"Ensaio da equipe")+'</p>':'<p class="service-minister">Direção do Louvor: <strong>'+esc(event.minister?.name||"A definir")+'</strong></p><p class="service-rehearsal">Ensaio: <strong>'+esc(serviceDateTimeLabel(event.rehearsalAt))+'</strong></p>';
  if(meeting&&event.location)copy+='<p class="service-meeting-location">Local: <strong>'+esc(event.location)+"</strong></p>";
  const canManage=canManageEventSongs(event)&&!event.archived;
  const tabs=meeting?'<section class="service-detail-panel meeting-expanded-chat">'+panel+"</section>":'<div class="service-detail-tabs"><button class="'+(tab==="songs"?"active":"")+'" data-service-tab="songs" data-service-id="'+esc(event.id)+'">Músicas</button>'+(rehearsal?"":'<button class="'+(tab==="team"?"active":"")+'" data-service-tab="team" data-service-id="'+esc(event.id)+'">Participantes</button><button class="service-chat-tab '+(tab==="chat"?"active":"")+'" data-service-tab="chat" data-service-id="'+esc(event.id)+'"><img src="/icons/chat.svg" alt=""> Chat</button>')+'</div><section class="service-detail-panel">'+panel+'</section>';
  const openContent=open?(meeting?tabs:'<section class="service-open-summary"><div><h3>'+title+'</h3>'+summary+'</div>'+(event.songIds.length?'<button class="primary-button start-service" data-start-service="'+esc(event.id)+'">Iniciar '+title+'</button>':"")+'</section>'+tabs):"";
  const meetingStyle=meeting?' style="border-left:4px solid #7952a3!important;box-shadow:inset 4px 0 0 #7952a3"':"";
  return '<article class="service-event-card event-'+typeClass+' '+(open?"open ":"")+(event.archived?"archived":"")+'"'+meetingStyle+' data-service-event="'+esc(event.id)+'" tabindex="0"><header><div class="service-date-badge"><strong>'+esc(serviceDay(event.date))+'</strong><span>'+esc(serviceMonth(event.date))+'</span></div><div class="service-card-copy"><span>'+esc(serviceWeekday(event.date))+" · "+esc(serviceCountdown(event.date))+'</span><h2>'+title+" · "+esc(time)+'</h2>'+copy+'</div>'+(!rehearsal&&!meeting?renderServiceTeamPreview(event):"")+(canManage||isAdmin?'<div class="service-admin-actions">'+(canManage?'<button class="secondary-button" data-edit-service="'+esc(event.id)+'">Editar músicas</button>':"")+(isAdmin?'<button class="danger-button" data-delete-service="'+esc(event.id)+'">Excluir</button>':"")+'</div>':"")+'</header>'+openContent+'</article>';
}

function renderArchivedServiceDetails(event){
  const meeting=event.type==="meeting",rehearsal=event.type==="rehearsal",tab=serviceDetailTabs.get(event.id)||"songs";
  const panel=meeting?renderServiceChat(event):tab==="team"?renderServiceTeam(event):tab==="chat"?renderServiceChat(event):renderServiceSongs(event);
  const confirmedPeople=serviceConfirmedPeople(event),typeClass=meeting?"meeting":rehearsal?"rehearsal":"cult",title=meeting?"Reunião":rehearsal?"Ensaio":"Culto";
  const summary=meeting?'<div class="service-summary-grid"><span>◐ <strong>'+esc(serviceWeekday(event.date))+'</strong></span><span>▣ <strong>'+esc(fmtDate(event.date+"T12:00:00"))+'</strong></span><span>◷ <strong>'+esc(event.serviceTime||"Horário a definir")+'</strong></span><span>⌛ <strong>encerrado</strong></span></div>'+(event.description?'<p class="service-meeting-description">'+esc(event.description)+'</p>':""):'<div class="service-summary-grid"><span>◐ <strong>'+esc(serviceWeekday(event.date))+'</strong></span><span>▣ <strong>'+esc(fmtDate(event.date+"T12:00:00"))+'</strong></span><span>◷ <strong>'+esc(event.serviceTime||"Horário a definir")+'</strong></span><span>⌛ <strong>encerrado</strong></span><span>✓ <strong>'+confirmedPeople.length+" participante"+(confirmedPeople.length===1?"":"s")+'</strong></span>'+(rehearsal?"":'<span>Ensaio <strong>'+esc(serviceDateTimeLabel(event.rehearsalAt))+'</strong></span>')+'</div>'+renderConfirmedPeople(event);
  const tabs=meeting?'<section class="service-detail-panel meeting-expanded-chat">'+panel+'</section>':'<div class="service-detail-tabs"><button class="'+(tab==="songs"?"active":"")+'" data-service-tab="songs" data-service-id="'+esc(event.id)+'">Músicas</button>'+(rehearsal?"":'<button class="'+(tab==="team"?"active":"")+'" data-service-tab="team" data-service-id="'+esc(event.id)+'">Participantes</button><button class="service-chat-tab '+(tab==="chat"?"active":"")+'" data-service-tab="chat" data-service-id="'+esc(event.id)+'"><img src="/icons/chat.svg" alt=""> Chat</button>')+'</div><section class="service-detail-panel">'+panel+'</section>';
  return '<section class="service-history-expanded service-event-card event-'+typeClass+' open">'+(meeting?tabs:'<section class="service-open-summary"><div><h3>'+title+'</h3>'+summary+'</div></section>'+tabs)+'</section>';
}

function renderServiceHistoryItem(event){
  const meeting=event.type==="meeting",rehearsal=event.type==="rehearsal",expanded=openServiceId===event.id;
  const typeClass=meeting?"meeting":rehearsal?"rehearsal":"cult",eventName=event.name||(meeting?"Reunião dos Tangedores":rehearsal?(event.description||"Ensaio"):"Culto");
  const rowDetail=meeting?esc(event.description||"Sem observações"):'Direção do louvor: <strong>'+esc(event.minister?.name||"A definir")+'</strong>';
  return '<div class="service-history-item event-'+typeClass+' '+(expanded?"expanded":"")+'"><button class="service-history-row" type="button" data-history-event="'+esc(event.id)+'" aria-expanded="'+expanded+'"><span class="service-history-date"><strong>'+esc(serviceDay(event.date))+'</strong> '+esc(serviceMonth(event.date).toLocaleLowerCase("pt-BR"))+'</span><span class="service-history-separator" aria-hidden="true">—</span><strong class="service-history-name">'+esc(eventName)+'</strong><span class="service-history-separator" aria-hidden="true">—</span><span class="service-history-minister">'+rowDetail+'</span><span class="service-history-chevron" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m7 9 5 5 5-5"/></svg></span></button>'+(expanded?renderArchivedServiceDetails(event):"")+'</div>';
}

function renderServicesPage(){
  const current=currentSong();if(current)return renderSong(current,false);
  const active=serviceEvents.filter(event=>!event.archived),history=serviceEvents.filter(event=>event.archived).sort((a,b)=>b.date.localeCompare(a.date));
  const activeList=active.map(renderServiceCard).join("")||'<div class="empty-list"><strong>Nenhum evento programado.</strong></div>';
  const historySection=isAdmin?'<section class="service-history"><button class="service-history-heading" id="service-history-toggle" type="button" aria-expanded="'+servicesHistoryOpen+'"><div><p class="eyebrow">ARQUIVO ADMINISTRATIVO</p><h2>Histórico</h2></div><span class="service-history-heading-actions" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m7 9 5 5 5-5"/></svg></span></button><div class="service-history-list" '+(servicesHistoryOpen?"":"hidden")+'>'+ (history.map(renderServiceHistoryItem).join("")||'<div class="empty-list compact"><strong>Nenhum evento encerrado no histórico.</strong></div>')+'</div></section>':"";
  return '<section class="catalog-page services-page"><div class="page-heading-actions"><div><p class="eyebrow">PROGRAMAÇÃO OFICIAL</p><h1 class="page-title">Eventos</h1></div>'+(isAdmin?'<div class="event-create-actions"><button class="primary-button meeting-button" id="new-meeting" type="button"><span class="event-plus">+</span> Reunião</button><button class="primary-button" id="new-service" type="button"><span class="event-plus">+</span> Culto</button><button class="primary-button rehearsal-button" id="new-rehearsal" type="button"><span class="event-plus">+</span> Ensaio</button></div>':"")+'</div><div class="service-event-list">'+activeList+'</div>'+historySection+'</section>';
}

function renderServiceDialog(){
  const event=serviceEvents.find(item=>item.id===editingServiceId),type=event?.type||editingServiceType||"cult",meeting=type==="meeting",rehearsal=type==="rehearsal";
  const limited=!isAdmin;if(!(isAdmin||event?.canManageSongs))return "";
  const selected=new Set(event?.songIds||[]),eligible=adminUsers.filter(user=>userRoles(user).some(role=>["member","editor","minister","admin"].includes(role)));
  const descriptionField=rehearsal||meeting?'<label class="form-label full-field">'+(meeting?"Observação (opcional)":"Descrição e finalidade")+'<textarea id="service-description" rows="3" '+(rehearsal?"required ":"")+'placeholder="Adicione uma observação, se desejar.">'+esc(event?.description||"")+'</textarea></label>':"";
  const mainFields=limited?"":descriptionField+'<div class="service-main-fields"><label class="form-label">Data <small>Obrigatório</small><input id="service-date" type="date" value="'+esc(event?.date||"")+'" required></label><label class="form-label">Horário <small>'+(rehearsal||meeting?"Obrigatório":"Padrão: 18:00")+'</small><input id="service-time" type="time" value="'+esc(event?.serviceTime||(rehearsal?"19:30":"18:00"))+'" required></label>'+(meeting?'<label class="form-label">Local <small>Obrigatório</small><input id="service-location" type="text" value="'+esc(event?.location||"")+'" placeholder="Informe o local da reunião" required></label>':"")+(!rehearsal&&!meeting?'<label class="form-label">Data e horário do ensaio <small>Padrão: 16:30 no mesmo dia</small><input id="service-rehearsal" type="datetime-local" value="'+esc(event?.rehearsalAt||"")+'"></label><label class="form-label">Direção do louvor <small>Opcional</small><select id="service-minister"><option value="">Definir depois</option>'+eligible.map(user=>'<option value="'+esc(user.id)+'" '+(event?.ministerId===user.id?"selected":"")+'>'+esc(user.name)+'</option>').join("")+'</select></label>':"")+'</div>';
  const selectedSongFields=meeting?"":'<p class="service-category-help">'+(rehearsal?"Selecione as músicas e escolha o tom utilizado no ensaio.":"Selecione as músicas, escolha o tom e informe se cada uma pertence ao Pré-culto, Culto, Oferta ou Backup.")+'</p><label class="search-box service-song-search"><span>⌕</span><input id="service-song-search" type="search" placeholder="Pesquisar música"></label><div class="service-song-picker">'+sortedSongs(songs).map(song=>{const checked=selected.has(song.id),key=serviceSongKey(event,song),category=event?.songCategories?.[song.id]||"cult";return '<div class="service-song-option '+(checked?"selected":"")+'" data-service-option data-title="'+esc(normalizedSongTitle(song.title))+'"><label class="service-song-check"><input type="checkbox" name="service-song" value="'+esc(song.id)+'" '+(checked?"checked":"")+'><span>'+esc(song.title)+'</span></label><div class="service-song-settings"><label class="service-key-select"><span>Tom</span><select data-service-key="'+esc(song.id)+'" '+(checked?"":"disabled")+'>'+keys.map(value=>'<option value="'+value+'" '+(value===key?"selected":"")+'>'+value+'</option>').join("")+'</select></label>'+(!rehearsal?'<label class="service-category-select"><span>Categoria</span><select data-service-category="'+esc(song.id)+'" '+(checked?"":"disabled")+'>'+Object.entries(serviceSongCategoryLabels).map(([value,label])=>'<option value="'+value+'" '+(value===category?"selected":"")+'>'+label+'</option>').join("")+'</select></label>':"")+'</div></div>';}).join("")+'</div>';
  const typeLabel=meeting?"reunião":rehearsal?"ensaio":"culto";
  return '<dialog id="service-dialog" class="dialog service-dialog"><form id="service-form" data-event-type="'+type+'" data-limited="'+limited+'"><div class="dialog-head"><div><p class="eyebrow">PROGRAMAÇÃO DE EVENTOS</p><h2>'+(limited?"Organizar músicas do culto":meeting?(event?"Editar reunião":"Programar Reunião de Músicos"):(event?"Editar ":"Criar ")+typeLabel)+'</h2></div><button class="icon-button" type="button" id="service-close">×</button></div>'+mainFields+selectedSongFields+'<p class="auth-error" id="service-error"></p><div class="dialog-actions"><button class="secondary-button" type="button" id="service-cancel">Cancelar</button><button class="primary-button" type="submit">'+(meeting?"Programar reunião":"Salvar e atualizar para todos")+'</button></div></form></dialog>';
}

function renderEditPage() {
  const current = currentSong();
  if (current) return renderSong(current, true);
  const matching = sortedSongs(songs.filter((song) => songMatches(song, query)));
  const list = query ? matching : activeLetter ? matching.filter((song) => initialLetter(song.title) === activeLetter) : [];
  const pendingChords = songs.filter(songNeedsChords).length;
  const pendingReview = songs.filter(song => song.needsReview).length;
  const heading = query ? 'Resultados da busca' : activeLetter ? `Músicas com ${esc(activeLetter)}` : 'Escolha uma letra';
  return `<section class="catalog-page"><p class="eyebrow">ÁREA RESTRITA · ADMINISTRADOR</p><h1 class="page-title">Editar músicas</h1><label class="search-box catalog-search"><span>⌕</span><input id="search" type="search" placeholder="Buscar título, frase ou palavra" value="${esc(query)}" /></label><p class="quiet-note">Escolha uma letra ou pesquise uma música. Clique no nome ou no lápis para abrir o editor completo de letra e cifras.</p><div class="review-summaries">${pendingChords ? `<p class="chord-review-summary"><strong>${pendingChords}</strong> ${pendingChords === 1 ? 'música precisa' : 'músicas precisam'} ser cifrada${pendingChords === 1 ? '' : 's'}.</p>` : ''}${pendingReview ? `<p class="manual-review-summary"><strong>${pendingReview}</strong> ${pendingReview === 1 ? 'música marcada' : 'músicas marcadas'} para revisar.</p>` : ''}</div><h2 class="section-title">Pastas por letra</h2>${renderLetterGrid()}<section class="catalog-results"><div class="results-heading"><h2>${heading}</h2>${activeLetter && !query ? `<button class="text-button" id="clear-letter">Ver todas as letras</button>` : ''}</div>${list.length || query || activeLetter ? renderSongRows(list, true) : '<p class="quiet-note">Clique em uma letra para carregar somente as músicas correspondentes.</p>'}</section></section>`;
}

function renderImportPage(){
  if(!canEditSongs())return '<section class="catalog-page"><p class="eyebrow">IMPORTAÇÃO</p><h1 class="page-title">Importar músicas</h1><div class="access-card"><span class="access-icon">🔒</span><h2>Acesso restrito</h2><p>Esta área está disponível para administradores e editores de música.</p></div></section>';
  const audioCard=isAdmin?`<article class="import-card import-bar import-audio-card"><div class="import-bar-copy"><span class="import-card-icon">♫</span><div><h2>Áudio</h2><p>Pesquise por uma música, selecione e escolha o arquivo de áudio a ser vinculado.</p></div></div><div class="import-bar-controls"><label class="import-inline-label">Pesquisar música<div class="audio-search-wrap"><input id="import-audio-search" class="text-input" type="search" placeholder="Digite uma palavra ou frase da letra para localizar a música" autocomplete="off"><div id="import-audio-results" class="audio-result-list" hidden></div><input id="import-audio-song" type="hidden"></div></label><input id="import-audio-file" type="file" accept="audio/*,video/webm" hidden><button id="import-audio-choose" type="button" class="secondary-button">Escolher áudio</button><button id="import-audio-attach" type="button" class="primary-button" disabled>Vincular áudio à música selecionada</button></div><p id="import-audio-feedback" class="form-feedback" aria-live="polite"></p></article>`:'';
  return `<section class="catalog-page import-page"><p class="eyebrow">BIBLIOTECA COMPARTILHADA</p><h1 class="page-title">Importar músicas</h1><div class="import-cards"><article class="import-card import-bar import-file-card"><div class="import-bar-copy"><span class="import-card-icon">▤</span><div><h2>Importar arquivo</h2><p>Arquivos suportados: .docx .pdf e .ppt</p></div></div><div class="import-bar-controls"><input id="file-input" type="file" accept=".doc,.docx,.pdf,.ppt,.pptx" multiple hidden><input id="folder-input" type="file" accept=".doc,.docx,.pdf,.ppt,.pptx" webkitdirectory directory multiple hidden><button id="import-files" type="button" class="primary-button">Escolher arquivos</button><button id="import-folder" type="button" class="secondary-button">Escolher pasta</button></div></article><article class="import-card import-bar import-link-card"><div class="import-bar-copy"><span class="import-card-icon">↗</span><div><h2>Link do Cifra Club</h2><p>Endereço da música</p></div></div><div class="import-bar-controls"><input id="import-url" class="text-input" type="url" placeholder="https://www.cifraclub.com.br/..."><button id="import-url-submit" type="button" class="primary-button">Importar</button></div><p id="url-feedback" class="form-feedback" hidden></p></article>${audioCard}</div><div id="import-results"></div></section>`;
}

function renderChordsPage() {
  const catalog = chordCatalogSymbols();
  if (!catalog.includes(chordEditorSymbol)) chordEditorSymbol = catalog.find(symbol => chordBase(symbol) === chordBase(chordEditorSymbol)) || catalog[0] || 'C';
  const loadedKey = `${chordEditorSymbol}:${chordEditorInstrument}`;
  if (loadedKey !== chordEditorLoadedKey) {
    chordEditorState = structuredClone(chordDefinition(chordEditorSymbol, chordEditorInstrument));
    chordEditorLoadedKey = loadedKey;
  }
  const guitar = chordEditorInstrument === 'violao';
  const helpText = guitar
    ? 'Escolha a nota-base e a variação no catálogo. Clique numa corda e casa para criar o dedo 1; os próximos cliques passam pelos dedos 2, 3, 4 e 5. O botão direito remove a bola. Quatro ou mais cordas na mesma casa formam uma pestana. Os símbolos inferiores alternam entre não tocar (×), tônica (●) e tocar (○). Limpar desenho apaga o formato em edição; Salvar aplica o desenho a todas as músicas. Novo acorde cria uma nomenclatura e Excluir remove a variação selecionada.'
    : 'Escolha a nota-base e a variação no catálogo. Clique numa tecla para marcar o dedo 1; os próximos cliques passam pelos dedos 2, 3, 4 e 5. O botão direito remove a marcação. Limpar desenho apaga o formato em edição; Salvar aplica o desenho a todas as músicas. Novo acorde cria uma nomenclatura e Excluir remove a variação selecionada.';
  const chordEditor = guitar
    ? '<div id="guitar-editor-host">'+renderGuitarEditor(chordEditorState)+'</div>'
    : '<div id="piano-editor-host">'+renderPianoKeyboard(chordEditorState,true)+'</div>';
  const activeBase = chordBase(chordEditorSymbol) || 'C';
  const variations = catalog.filter(symbol => chordBase(symbol) === activeBase);
  const addForm = chordCatalogAdding ? `<form id="chord-catalog-add-form" class="chord-catalog-add-form"><label class="form-label">Nomenclatura do novo acorde<input id="new-chord-symbol" maxlength="24" placeholder="Ex.: ${activeBase}sus4 ou ${activeBase}/E" /></label><button class="primary-button" type="submit">Adicionar</button><button class="secondary-button" id="cancel-add-chord" type="button">Cancelar</button></form>` : '';
  return `<section class="catalog-page chord-admin-page"><div class="chord-admin-shell"><p class="eyebrow">ÁREA RESTRITA · ADMINISTRADOR</p><h1 class="page-title">Editor de acordes</h1><p class="page-intro">Escolha a nota-base e sua variação. Depois de salvar, o desenho será usado sempre que essa cifra aparecer nas músicas.</p><div class="instrument-switch chord-primary-switch" role="group" aria-label="Instrumento"><button type="button" data-chord-instrument="violao" class="${guitar ? 'active' : ''}">Violão / guitarra</button><button type="button" data-chord-instrument="teclado" class="${!guitar ? 'active' : ''}">Piano / teclado</button></div><section class="chord-catalog-picker"><div class="chord-picker-head"><strong>Nota-base</strong><div class="chord-catalog-manage"><button class="secondary-button" id="add-chord-catalog" type="button">＋ Novo acorde</button><button class="danger-button" id="delete-chord-catalog" type="button">Excluir ${esc(chordEditorSymbol)}</button></div></div><div class="chord-base-buttons">${notesSharp.map(base => `<button type="button" class="chord-choice ${base === activeBase ? 'active' : ''}" data-chord-base="${base}">${base}</button>`).join('')}</div><strong class="variation-title">Variações de ${esc(activeBase)}</strong><div class="chord-variation-buttons">${variations.map(symbol => `<button type="button" class="chord-variation ${symbol === chordEditorSymbol ? 'active' : ''}" data-chord-symbol="${esc(symbol)}"><span>${esc(symbol)}</span><small>${esc(chordVariationLabel(symbol,activeBase))}</small></button>`).join('') || '<span class="quiet-note">Nenhuma variação cadastrada.</span>'}</div>${addForm}</section><div class="chord-editor-workarea"><div class="chord-admin-card ${guitar ? 'guitar-card' : 'piano-card'}">${chordEditor}</div><aside class="chord-admin-actions"><button class="secondary-button" id="chord-admin-clear" type="button">Limpar desenho</button><button class="primary-button" id="chord-admin-save" type="button">Salvar acorde ${esc(chordEditorSymbol)}</button></aside></div><p class="quiet-note chord-admin-footnote">Novos acordes são organizados automaticamente pela nota-base digitada.</p></div></section>`;
}

function renderMembersPage(){
  const labels={pending:'Aguardando liberação',member:'Membro',student:'Aluno',editor:'Editor de música',minister:'Ministro de louvor',admin:'Administrador'};
  const instruments=memberFunctionLabels;
  const editing=adminUsers.find(user=>user.id===editingMemberId);
  const dialog=editing?`<dialog id="member-edit-dialog" class="dialog account-dialog" open><form id="member-edit-form"><div class="dialog-head"><div><p class="eyebrow">ADMINISTRAÇÃO</p><h2>Editar membro</h2></div><button class="icon-button" id="member-edit-close" type="button">×</button></div><label class="form-label">Nome e sobrenome<input id="member-edit-name" value="${esc(editing.name)}" required></label><label class="form-label">E-mail<input id="member-edit-email" type="email" value="${esc(editing.email)}" required></label><fieldset class="role-checks instrument-checks"><legend>Cargos e permissões</legend>${[['member','Membro'],['editor','Editor de música'],['minister','Ministro de louvor'],['student','Aluno'],['admin','Administrador']].map(([value,label])=>`<label><input type="checkbox" name="member-edit-role" value="${value}" ${hasUserRole(editing,value)?'checked':''}><span>${label}</span></label>`).join('')}<small>Sem nenhum cargo ativo, o cadastro fica aguardando liberação.</small></fieldset><label class="lesson-access-check"><input id="member-edit-lesson-access" type="checkbox" ${(editing.lessonAccess||hasUserRole(editing,'student'))?'checked':''}><span>Liberar acesso à aba Aulas para este membro</span></label><label class="form-label student-instrument-field">Instrumento do aluno<select id="member-edit-student-instrument"><option value="">Selecione</option>${studentInstrumentOptions.map(([value,label])=>`<option value="${value}" ${editing.studentInstrument===value?'selected':''}>${label}</option>`).join('')}</select></label><fieldset class="instrument-checks"><legend>Funções e instrumentos</legend>${memberFunctionOptions.map(([value,label])=>`<label><input type="checkbox" name="member-edit-instrument" value="${value}" ${(editing.instruments||[]).includes(value)?'checked':''}><span>${label}</span></label>`).join('')}</fieldset><label class="form-label">Redefinir senha <small>Deixe vazio para manter a atual</small><input id="member-edit-password" type="password" autocomplete="new-password"></label><p class="auth-error" id="member-edit-error"></p><div class="dialog-actions member-edit-actions"><button class="danger-button" id="member-delete" type="button">Excluir cadastro</button><span></span><button class="secondary-button" id="member-edit-cancel" type="button">Cancelar</button><button class="primary-button" type="submit">Salvar alterações</button></div></form></dialog>`:'';
  return `<section class="catalog-page admin-list-page"><p class="eyebrow">ÁREA RESTRITA · ADMINISTRADOR</p><h1 class="page-title">Membros e acessos</h1><p class="page-intro">Clique em um membro para editar seus dados, funções, cargos e acesso às aulas. Senhas atuais nunca são exibidas.</p><div class="admin-member-list">${adminUsers.map(user=>{const roles=userRoles(user);return `<button class="admin-member-card ${roles.includes('pending')?'pending':''}" data-edit-member="${esc(user.id)}"><div><strong>${esc(user.name)}</strong><span>${esc(user.email)}</span><small>${user.lessonAccess&&user.studentInstrument?`Aulas · ${esc(studentInstrumentLabels[user.studentInstrument]||user.studentInstrument)}`:(user.instruments||[]).map(item=>instruments[item]||item).map(esc).join(' · ')||'Nenhum instrumento'}</small></div><div class="member-login-info"><small>${roles.map(role=>labels[role]||role).join(' · ')}${user.lessonAccess?' · Aulas':''}</small><small>Último login: ${user.lastLoginAt?fmtDateTime(user.lastLoginAt):'ainda não entrou'}</small></div></button>`}).join('')||'<div class="empty-list"><strong>Nenhum cadastro recebido.</strong></div>'}</div>${dialog}</section>`;
}

function renderRequestsPage(){
  const labels={open:'Nova',reviewing:'Em análise',done:'Concluída',rejected:'Rejeitada'};
  const instruments=memberFunctionLabels;
  const pending=adminUsers.filter(user=>userRoles(user).includes('pending'));
  const requestKinds={lyrics:'Letra',chords:'Cifra',both:'Letra e cifra',other:'Outro ajuste'};
  const active=adjustmentRequests.filter(item=>!['done','rejected'].includes(item.status));
  const history=adjustmentRequests.filter(item=>['done','rejected'].includes(item.status));
  const card=(item,historical=false)=>`<article class="request-card status-${esc(item.status)}"><div class="request-card-head"><div><div class="request-badges"><span class="request-status">${labels[item.status]||item.status}</span><span class="request-kind kind-${esc(item.kind||'other')}">${esc(requestKinds[item.kind]||requestKinds.other)}</span></div><h2>${esc(item.songTitle)}</h2></div>${historical?'':`<div class="request-icon-actions"><button class="request-icon-button request-edit" data-request-song="${esc(item.songId)}" title="Abrir no editor" aria-label="Abrir no editor">${uiIcon('pencil')}</button><button class="request-icon-button request-complete" data-request-action="done" data-request-id="${esc(item.id)}" title="Concluir solicitação" aria-label="Concluir solicitação">${uiIcon('check')}</button><button class="request-icon-button request-reject" data-request-action="rejected" data-request-id="${esc(item.id)}" title="Rejeitar solicitação" aria-label="Rejeitar solicitação">${uiIcon('reject')}</button></div>`}</div><p>${esc(item.message)}</p><footer><span>${esc(item.userName)}${item.userEmail?` · ${esc(item.userEmail)}`:''}</span><time>${fmtDate(item.createdAt)}</time>${historical&&item.resolvedBy?`<span>Finalizada por ${esc(item.resolvedBy)}</span>`:''}</footer></article>`;
  return `<section class="catalog-page admin-list-page"><p class="eyebrow">ÁREA RESTRITA · ADMINISTRADOR</p><h1 class="page-title">Solicitações</h1><section class="pending-registrations"><div class="admin-section-heading"><div><h2>Cadastros aguardando aprovação</h2><p>Libere o cargo de membro para permitir o acesso à biblioteca.</p></div><span class="pending-count">${pending.length}</span></div><div class="pending-registration-list">${pending.map(user=>`<article class="pending-registration-card"><div><strong>${esc(user.name)}</strong><span>${esc(user.email)}</span><small>${(user.instruments||[]).map(item=>instruments[item]||item).map(esc).join(' · ')||'Nenhum instrumento'} · cadastro em ${fmtDateTime(user.createdAt)}</small></div><div class="pending-registration-actions"><button class="danger-button" type="button" data-reject-user="${esc(user.id)}">Recusar</button><button class="primary-button" type="button" data-approve-user="${esc(user.id)}">Aprovar como membro</button></div></article>`).join('')||'<div class="empty-list compact"><strong>Nenhum cadastro pendente.</strong></div>'}</div></section><section class="adjustment-requests"><div class="admin-section-heading"><div><h2>Ajustes de músicas</h2><p>Pedidos de correção enviados pelos membros.</p></div><button class="secondary-button request-history-toggle" id="request-history-toggle" type="button">Histórico <span>${history.length}</span></button></div><div class="request-list">${active.map(item=>card(item)).join('')||'<div class="empty-list"><strong>Nenhum pedido aguardando ação.</strong></div>'}</div><div class="request-history" ${requestsHistoryOpen?'':'hidden'}><div class="admin-section-heading"><div><h2>Histórico</h2><p>Solicitações concluídas ou rejeitadas.</p></div></div><div class="request-list">${history.map(item=>card(item,true)).join('')||'<div class="empty-list compact"><strong>O histórico está vazio.</strong></div>'}</div></div></section></section>`;
}

async function persistChordLibrary(successMessage) {
  const response = await fetch('/api/chords', { method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify(chordDefinitions) });
  if (!response.ok) throw new Error('Não foi possível salvar o catálogo de acordes.');
  chordDefinitions = await response.json();
  await metaPut('chord-definitions', chordDefinitions);
  if (successMessage) showToast(successMessage);
}

async function saveChordDefinition() {
  if (!isAdmin) return;
  chordDefinitions = { ...chordDefinitions, [chordEditorSymbol]: { ...(chordDefinitions[chordEditorSymbol] || {}), [chordEditorInstrument]: structuredClone(chordEditorState) } };
  try {
    await persistChordLibrary(`Acorde ${chordEditorSymbol || 'C'} salvo.`);
  } catch { showToast('Não foi possível salvar o acorde no servidor.'); }
}

function renderAccountDialog(){
  const instruments=memberFunctionOptions;
  if(currentUser)return `<dialog id="account-dialog" class="dialog account-dialog"><div class="dialog-head"><div><p class="eyebrow">MINHA CONTA</p><h2>${esc(currentUser.name)}</h2></div><button class="icon-button" type="button" id="account-close" aria-label="Fechar">×</button></div><div class="account-profile-summary">${renderPersonAvatar(currentUser,'account-profile-avatar')}<div><p class="account-email">${esc(currentUser.email)}</p><div class="account-instruments">${(currentUser.instruments||[]).map(value=>`<span>${esc(memberFunctionLabels[value]||value)}</span>`).join('')}</div></div></div>${renderThemePicker()}<div class="dialog-actions"><button class="primary-button" id="account-profile-edit" type="button">Ajustar minha conta</button><button class="secondary-button" id="account-logout" type="button">Sair da conta</button></div></dialog><dialog id="profile-dialog" class="dialog account-dialog"><form id="profile-form"><div class="dialog-head"><div><p class="eyebrow">MEU PERFIL</p><h2>Dados, foto e funções</h2></div><button class="icon-button" type="button" id="profile-close" aria-label="Fechar">×</button></div><label class="profile-photo-picker"><span id="profile-photo-preview">${renderPersonAvatar(currentUser,'account-profile-avatar')}</span><strong>Escolher foto</strong><small>JPG, PNG ou WebP · até 5 MB</small><input id="profile-photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp"></label><label class="form-label">E-mail<input id="profile-email" type="email" value="${esc(currentUser.email)}" required></label><fieldset class="instrument-checks"><legend>Quais instrumentos ou funções você exerce?</legend>${instruments.map(([value,label])=>`<label><input type="checkbox" name="profile-instrument" value="${value}" ${(currentUser.instruments||[]).includes(value)?'checked':''}><span>${label}</span></label>`).join('')}</fieldset><fieldset class="password-change"><legend>Alterar senha (opcional)</legend><label class="form-label">Senha atual<input id="profile-current-password" type="password" autocomplete="current-password"></label><label class="form-label">Nova senha<input id="profile-new-password" type="password" autocomplete="new-password"></label><label class="form-label">Confirmar nova senha<input id="profile-password-confirm" type="password" autocomplete="new-password"></label><small>8 caracteres, letra maiúscula, número e caractere especial.</small></fieldset><p class="auth-error" id="profile-error"></p><div class="dialog-actions"><button class="secondary-button" id="profile-cancel" type="button">Cancelar</button><button class="primary-button" type="submit">Salvar perfil</button></div></form></dialog>`;
  const login=accountMode==='login';
  const fields=login
    ? `<form id="account-form"><label class="form-label">E-mail<input id="account-email" type="email" autocomplete="email" required></label><label class="form-label">Senha<input id="account-password" type="password" autocomplete="current-password" required></label><p class="auth-error" id="account-error"></p><div class="dialog-actions"><button class="primary-button" type="submit">Entrar</button></div></form>`
    : `<form id="account-form"><label class="form-label">Nome e sobrenome<input id="account-name" autocomplete="name" required></label><fieldset class="instrument-checks"><legend>Instrumentos e funções</legend>${instruments.map(([value,label])=>`<label><input type="checkbox" name="account-instrument" value="${value}"><span>${label}</span></label>`).join('')}</fieldset><label class="form-label">E-mail<input id="account-email" type="email" autocomplete="email" required></label><label class="form-label">Senha<input id="account-password" type="password" autocomplete="new-password" minlength="8" required><small>8 caracteres, letra maiúscula, número e caractere especial.</small></label><label class="form-label">Confirmar senha<input id="account-password-confirm" type="password" autocomplete="new-password" required></label><p class="auth-error" id="account-error"></p><div class="dialog-actions"><button class="primary-button" type="submit">Criar cadastro</button></div></form>`;
  return `<dialog id="account-dialog" class="dialog account-dialog"><div class="dialog-head"><div><p class="eyebrow">COMUNIDADE DE MÚSICOS</p><h2>${login?'Entrar na conta':'Criar cadastro'}</h2></div><button class="icon-button" type="button" id="account-close" aria-label="Fechar">×</button></div>${fields}<button class="text-button account-switch" id="account-switch" type="button">${login?'Ainda não tenho cadastro':'Já possuo cadastro'}</button></dialog>`;
}

function renderThemePicker(){
  return '';
}

function renderGateAccountForm(){
  const login=accountMode==='login';
  const instruments=memberFunctionOptions;
  return `<form id="account-form" class="access-form">${login?'':`<label class="form-label">Nome e sobrenome<input id="account-name" autocomplete="name" required></label><fieldset class="instrument-checks"><legend>Com quais instrumentos ou funções você atua?</legend>${instruments.map(([value,label])=>`<label><input type="checkbox" name="account-instrument" value="${value}"><span>${label}</span></label>`).join('')}</fieldset>`}<label class="form-label">E-mail<input id="account-email" type="email" autocomplete="email" required></label><label class="form-label">Senha<input id="account-password" type="password" autocomplete="${login?'current-password':'new-password'}" minlength="8" required></label>${login?'':`<small>8 caracteres, letra maiúscula, número e caractere especial.</small><label class="form-label">Confirmar senha<input id="account-password-confirm" type="password" autocomplete="new-password" required></label>`}<p class="auth-error" id="account-error"></p><button class="primary-button" type="submit">${login?'Entrar':'Enviar cadastro'}</button></form><button class="text-button account-switch" id="account-switch" type="button">${login?'Ainda não tenho cadastro':'Já possuo cadastro'}</button>`;
}

function renderAdminAccessDialog(){
  return `<dialog id="auth-dialog" class="dialog auth-dialog"><form id="auth-form"><div class="dialog-head"><div><p class="eyebrow">ACESSO RESTRITO</p><h2>${setupRequired?'Criar administrador':'Entrar como administrador'}</h2></div><button class="icon-button" type="button" id="auth-close" aria-label="Fechar">×</button></div><label class="form-label">Senha<input id="admin-password" type="password" autocomplete="current-password" minlength="8" required /></label><p class="auth-error" id="auth-error"></p><div class="dialog-actions"><button class="secondary-button" type="button" id="auth-cancel">Cancelar</button><button class="primary-button" type="submit">${setupRequired?'Criar acesso':'Entrar'}</button></div></form></dialog>`;
}

function renderAccessGate(){
  return `<main class="access-gate"><section class="access-gate-card"><div class="gate-brand"><img class="gate-brand-logo" src="/brand/house-logo-dark.svg" alt="HOUSE · Sua casa"><img class="gate-brand-word" src="/brand/tangedores-dark.svg" alt="Tangedores"></div><p class="eyebrow">BIBLIOTECA PRIVADA</p><h1>${accountMode==='login'?'Entrar':'Solicitar acesso'}</h1><p>${accountMode==='login'?'Entre com seu cadastro para acessar a biblioteca.':'Após o cadastro, um administrador precisa liberar seu acesso.'}</p>${renderGateAccountForm()}<button class="admin-entry-link" id="auth-open" type="button">Acesso administrativo</button></section>${renderAdminAccessDialog()}<div class="toast" id="toast" aria-live="polite"></div></main>`;
}

function renderPendingGate(){
  return `<main class="access-gate"><section class="access-gate-card pending-access"><div class="gate-brand"><img class="gate-brand-logo" src="/brand/house-logo-dark.svg" alt="HOUSE · Sua casa"><img class="gate-brand-word" src="/brand/tangedores-dark.svg" alt="Tangedores"></div><p class="eyebrow">CADASTRO RECEBIDO</p><h1>Aguardando liberação</h1><p>Olá, ${esc(currentUser.name.split(' ')[0])}. Seu cadastro foi enviado aos administradores. A biblioteca será liberada quando você receber o cargo de membro.</p><span class="pending-badge">Acesso pendente</span><button class="secondary-button" id="account-logout" type="button">Sair da conta</button></section><div class="toast" id="toast" aria-live="polite"></div></main>`;
}

function renderHomePage(){
  return `<section class="home-welcome"><div class="home-welcome-copy"><p class="eyebrow">MÚSICA · COMUNHÃO · ORGANIZAÇÃO</p><h1><span class="home-heading-intro">Seja bem-vindo ao</span><span class="home-heading-brand">HOUSE Tangedores</span></h1><p class="home-lead">Uma ferramenta criada para organizar as atividades musicais da nossa igreja e reunir, em um só lugar, nosso repertório, cifras, escalas, ensaios e orientações.</p><p>Nosso propósito é tornar o acesso e o aprendizado dos cânticos mais simples, ajudando cada músico a se preparar com antecedência e aproveitar melhor o tempo no dia a dia. Assim, podemos cumprir nossa missão como tangedores de maneira prática, organizada e em unidade.</p><div class="home-quick-actions"><button data-page="music"><strong>Biblioteca musical</strong><span>Consulte letras, cifras e orientações.</span></button><button data-page="practice"><strong>Minha prática</strong><span>Reúna os cânticos que deseja estudar.</span></button><button data-page="services"><strong>Próximos eventos</strong><span>Acompanhe cultos, ensaios e escalas.</span></button></div></div></section>`;
}

function auditValue(value,key){
  if(value===undefined||value===null||value==='')return 'Não informado';
  if(key==='chords'&&Array.isArray(value))return value.map(item=>`${item.symbol} · linha ${Number(item.line)+1}`).join('\n')||'Sem cifras';
  if(key==='parts'&&Array.isArray(value))return value.join(' · ')||'Sem classificação';
  if(key==='bold'&&Array.isArray(value))return value.some(Boolean)?'Possui trechos em negrito':'Sem trechos em negrito';
  if(key==='needsReview')return value?'Marcada para revisão':'Sem marcação de revisão';
  if(key==='songIds'&&Array.isArray(value))return value.map(id=>songs.find(song=>song.id===id)?.title||id).join('\n')||'Nenhuma música';
  if(key==='songKeys'&&typeof value==='object')return Object.entries(value).map(([id,tone])=>`${songs.find(song=>song.id===id)?.title||id}: ${tone}`).join('\n')||'Nenhum tom';
  if(key==='materials'&&Array.isArray(value))return value.map(item=>`${item.type}: ${item.title}`).join('\n')||'Nenhum material';
  if(key==='quiz'&&Array.isArray(value))return value.map((item,index)=>`${index+1}. ${item.question}`).join('\n')||'Sem perguntas';
  if(key==='requiresPractical')return value?'Sim':'Não';
  if(typeof value==='object')return JSON.stringify(value,null,2);
  return String(value);
}
function auditComparison(entry){
  const labels={title:'Título',text:'Letra',chords:'Cifras',parts:'Partes da música',bold:'Formatação',originalKey:'Tom original',bpm:'BPM',notes:'Comentários e orientações',needsReview:'Marcação de revisão',audio:'Áudio',type:'Tipo',description:'Descrição',date:'Data',serviceTime:'Horário',rehearsalAt:'Data do ensaio',ministerId:'Direção do louvor',songIds:'Lista de músicas',songKeys:'Tons das músicas',assignments:'Escala',attendance:'Presenças',order:'Ordem',requiresPractical:'Exige prova prática',materials:'Materiais',quiz:'Quiz'};
  const keys=entry.changes?.length?Object.entries(labels).filter(([,label])=>entry.changes.includes(label)).map(([key])=>key):[...new Set([...Object.keys(entry.before||{}),...Object.keys(entry.after||{})])].filter(key=>JSON.stringify(entry.before?.[key]??null)!==JSON.stringify(entry.after?.[key]??null)&&labels[key]);
  return keys.map(key=>`<section class="audit-compare-row"><h3>${esc(labels[key]||key)}</h3><div class="audit-compare-columns"><div><span>Antes</span><pre>${esc(auditValue(entry.before?.[key],key))}</pre></div><div><span>Depois</span><pre>${esc(auditValue(entry.after?.[key],key))}</pre></div></div></section>`).join('')||'<p class="quiet-note">Não há campos comparáveis neste registro.</p>';
}

function renderAuditPage(){
  const actions={create:'Criou',update:'Alterou',delete:'Excluiu',revert:'Reverteu'};
  const selected=auditEntries.find(item=>item.id===selectedAuditId);
  const detail=selected?`<dialog id="audit-detail-dialog" class="dialog audit-detail-dialog" open><div class="dialog-head"><div><p class="eyebrow">COMPARATIVO DA ALTERAÇÃO</p><h2>${esc(selected.label||selected.entityType)}</h2><small>${esc(selected.actor?.name||'Administrador')} · ${esc(fmtDateTime(selected.at))}</small></div><button class="icon-button" id="audit-detail-close" type="button" aria-label="Fechar">×</button></div><div class="audit-comparison">${auditComparison(selected)}</div><div class="dialog-actions">${['song','event','chords','lesson'].includes(selected.entityType)&&selected.action!=='revert'?`<button class="secondary-button" data-revert-audit="${esc(selected.id)}">Reverter alteração</button>`:''}<button class="primary-button" id="audit-detail-ok" type="button">Fechar</button></div></dialog>`:'';
  return `<section class="catalog-page audit-page"><p class="eyebrow">EDITOR · ADMINISTRADOR</p><h1 class="page-title">Histórico de alterações</h1><p class="page-intro">Consulte quem alterou cada conteúdo. Clique em um registro para comparar o antes e o depois.</p><div class="audit-list">${auditEntries.map(item=>`<button class="audit-card" data-audit-detail="${esc(item.id)}"><div><strong>${esc(item.actor?.name||'Administrador')} ${String(actions[item.action]||item.action).toLocaleLowerCase('pt-BR')} ${esc(item.label||item.entityType)}</strong><span>${esc(fmtDateTime(item.at))}</span>${item.changes?.length?`<small>Alterações: ${item.changes.map(esc).join(' · ')}</small>`:''}</div><span class="audit-open-indicator">Ver comparação →</span></button>`).join('')||'<div class="empty-list"><strong>Nenhuma alteração registrada ainda.</strong></div>'}</div>${detail}</section>`;
}
function renderNotifications(){
  const unread=notifications.filter(item=>!item.read).length;
  return `<div class="notification-center"><button class="notification-button ${unread?'has-unread':''}" id="notification-toggle" aria-label="Notificações"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>${unread?`<b>${unread}</b>`:''}</button><div class="notification-popover" ${notificationOpen?'':'hidden'}><header><strong>Notificações</strong><span>${unread} nova${unread===1?'':'s'}</span></header>${notifications.slice(0,20).map(item=>`<button class="notification-item ${item.read?'':'unread'}" data-notification="${esc(item.id)}" data-notification-type="${esc(item.type||'')}" data-notification-page="${esc(item.targetPage||'') }" data-notification-target="${esc(item.targetId||item.entityId||'')}" data-notification-event="${esc(item.entityId||'')}"><strong>${esc(item.title)}</strong><span>${esc(item.message)}</span><small>${esc(fmtDateTime(item.createdAt))}</small></button>`).join('')||'<p>Nenhuma notificação.</p>'}</div></div>`;
}

function render() {
  document.body.classList.remove('mobile-menu-open');
  if(!isAdmin&&!currentUser){root.innerHTML=renderAccessGate();bindEvents();return;}
  if(!isAdmin&&currentUser?.role==='pending'){root.innerHTML=renderPendingGate();bindEvents();return;}
  if(!isAdmin&&!['home','music','practice','lessons','services','edit','import'].includes(currentPage))currentPage='music';
  if(isStudent()&&!['home','music','practice','lessons'].includes(currentPage))currentPage='music';
  if(currentPage==='lessons'&&!isAdmin&&!hasLessonAccess())currentPage='music';
  if (['edit','import'].includes(currentPage) && !canEditSongs()) currentPage = 'music';
  if (currentPage === 'chords' && !isAdmin) currentPage = 'music';
  if (['members','requests','audit'].includes(currentPage) && !isAdmin) currentPage='music';
  const pageContent = currentPage === 'home' ? renderHomePage()
    : currentPage === 'music' ? renderMusicPage()
      : currentPage === 'practice' ? renderPracticePage()
      : currentPage === 'lessons' ? renderLessonsPage()
      : currentPage === 'services' ? renderServicesPage()
      : currentPage === 'import' ? renderImportPage()
        : currentPage === 'edit' ? renderEditPage()
          : currentPage === 'chords' ? renderChordsPage()
            : currentPage === 'members' ? renderMembersPage() : currentPage==='requests'?renderRequestsPage():renderAuditPage();
  const pendingRegistrationCount=adminUsers.filter(user=>userRoles(user).includes('pending')).length;
  const links=[['home','Página Inicial','⌂'],['music','Músicas','♫'],['practice','Prática','★'],...(isAdmin||!isStudent()?[['services','Eventos','▣']]:[]),...(hasLessonAccess()?[['lessons','Aulas','▤']]:[])];
  const editorActive=adminMenuOpen==='editor'||(!adminMenuOpen&&['edit','chords','import','audit'].includes(currentPage)),adminActive=adminMenuOpen==='admin'||(!adminMenuOpen&&['members','requests'].includes(currentPage));
  const editorMenu=canEditSongs()?`<div class="nav-group"><button class="nav-link ${editorActive?'active':''}" data-nav-group="editor"><span class="nav-icon">✎</span><span>Editor</span></button><div class="nav-submenu ${adminMenuOpen==='editor'?'open':''}"><button data-page="edit">Letra/Cifra</button>${isAdmin?'<button data-page="chords">Acordes</button>':''}<button data-page="import">Importar música</button>${isAdmin?'<button data-page="audit">Histórico</button><button data-page="lessons">Aulas</button>':''}</div></div>`:'';
  const adminMenu=isAdmin?`<div class="nav-group"><button class="nav-link ${adminActive?'active':''}" data-nav-group="admin"><span class="nav-icon">⚙</span><span>Administração</span></button><div class="nav-submenu ${adminMenuOpen==='admin'?'open':''}"><button data-page="members">Membros</button><button data-page="requests">Solicitações${pendingRegistrationCount?` (${pendingRegistrationCount})`:''}</button></div></div>`:'';
  const navigationHtml=`${links.map(([page,label,icon])=>`<button class="nav-link ${!adminMenuOpen&&currentPage===page?'active':''}" data-page="${page}"><span class="nav-icon">${icon}</span><span>${label}</span></button>`).join('')}${editorMenu}${adminMenu}`;
  root.innerHTML = `<div class="app-shell"><header class="topbar"><button class="menu-toggle" id="menu-toggle" type="button" aria-label="Abrir menu de páginas" aria-expanded="false"><span></span><span></span><span></span></button><button class="brand" id="brand-home" type="button" aria-label="Voltar à página inicial"><span class="brand-mark house-brand"><img class="house-brand-logo" src="/brand/house-logo-white.svg" alt="HOUSE · Sua casa"><span class="house-brand-divider" aria-hidden="true"></span><img class="house-brand-word" src="/brand/tangedores-white.svg" alt="Tangedores"></span></button><nav class="main-nav" aria-label="Menu principal">${navigationHtml}</nav><button class="mobile-nav-backdrop" id="mobile-nav-backdrop" type="button" aria-label="Fechar menu"></button><div class="topbar-actions"><div class="connection"><span class="status-dot ${navigator.onLine ? 'online' : 'offline'}"></span>${navigator.onLine ? 'Conectado' : 'Offline'}${pendingSync.length ? ` · ${pendingSync.length} pendente(s)` : ''}</div><button class="auth-button account-button" id="account-open">${currentUser?esc(currentUser.name.split(' ')[0]):'Conta'}</button>${isAdmin&&!currentUser ? '<button class="auth-button" id="auth-logout">Sair do admin</button>' : ''}</div></header><main class="main-content" id="main-content">${pageContent}</main><dialog id="edit-dialog" class="dialog"><form method="dialog" id="edit-form"><div class="dialog-head"><div><p class="eyebrow">EDITOR</p><h2 id="editor-heading">Editar música</h2></div><button class="icon-button close-dialog" value="cancel" aria-label="Fechar">×</button></div><div id="editor-fields"></div><div class="dialog-actions"><button class="secondary-button" value="cancel">Cancelar</button><button class="primary-button" id="save-song" value="default">${isAdmin?'Salvar música':'Enviar para revisão'}</button></div></form></dialog><dialog id="chord-dialog" class="dialog chord-dialog"><div id="chord-detail"></div><div class="dialog-actions"><button class="primary-button" id="close-chord">Fechar</button></div></dialog><dialog id="auth-dialog" class="dialog auth-dialog"><form id="auth-form"><div class="dialog-head"><div><p class="eyebrow">ACESSO RESTRITO</p><h2>${setupRequired ? 'Criar administrador' : 'Entrar como administrador'}</h2></div><button class="icon-button" type="button" id="auth-close" aria-label="Fechar">×</button></div><p class="auth-description">${setupRequired ? 'Defina uma senha com pelo menos 8 caracteres. Ela será usada para autorizar importações e alterações.' : 'Digite a senha de administrador para gerenciar a biblioteca.'}</p><label class="form-label">Senha<input id="admin-password" type="password" autocomplete="${setupRequired ? 'new-password' : 'current-password'}" minlength="8" required /></label><p class="auth-error" id="auth-error"></p><div class="dialog-actions"><button class="secondary-button" type="button" id="auth-cancel">Cancelar</button><button class="primary-button" type="submit">${setupRequired ? 'Criar acesso' : 'Entrar'}</button></div></form></dialog>${renderAccountDialog()}${currentPage==='services'?renderServiceDialog():''}<dialog id="request-dialog" class="dialog request-dialog"><form id="request-form"><div class="dialog-head"><div><p class="eyebrow">SUGERIR CORREÇÃO</p><h2>${esc(currentSong()?.title||'Música')}</h2></div><button class="icon-button" type="button" id="request-close" aria-label="Fechar">×</button></div><label class="form-label">Tipo de alteração<select id="request-kind" required><option value="lyrics">Letra</option><option value="chords">Cifra</option><option value="both">Letra e cifra</option><option value="other">Outro ajuste</option></select></label><label class="form-label">Qual é a correção?<textarea id="request-message" rows="6" maxlength="2000" required placeholder="Informe o trecho atual e explique exatamente como ele deve ficar."></textarea></label><p class="auth-error" id="request-error"></p><div class="dialog-actions"><button class="secondary-button" type="button" id="request-cancel">Cancelar</button><button class="primary-button" type="submit">Enviar aos administradores</button></div></form></dialog><div class="toast" id="toast" aria-live="polite"></div></div>`;
  document.querySelector('.connection')?.remove();
  const mainContent=document.querySelector('#main-content');
  document.querySelector('.topbar-actions')?.insertAdjacentHTML('afterbegin',renderNotifications());
  const editorNavIcon=document.querySelector('[data-nav-group="editor"] .nav-icon');
  const adminNavIcon=document.querySelector('[data-nav-group="admin"] .nav-icon');
  if(editorNavIcon){editorNavIcon.innerHTML=uiIcon('pencil');editorNavIcon.style.backgroundImage='none';}
  if(adminNavIcon){adminNavIcon.innerHTML=uiIcon('person');adminNavIcon.style.backgroundImage='none';}
  for(const dialogId of ['member-edit-dialog','audit-detail-dialog','lesson-editor-dialog']){
    const dialog=document.querySelector(`#${dialogId}`);
    if(dialog?.hasAttribute('open')){dialog.removeAttribute('open');try{dialog.showModal();}catch{dialog.setAttribute('open','');}}
  }
  const pageHelp=renderCurrentHelp();
  if(pageHelp&&!currentSong())mainContent?.insertAdjacentHTML('afterbegin',pageHelp);
  const accountButton=document.querySelector('#account-open');
  if(accountButton){accountButton.innerHTML=currentUser?.photoUrl?`<img class="account-photo" src="${esc(currentUser.photoUrl)}" alt="">`:'<img src="/icons/person.svg" alt="">';accountButton.setAttribute('aria-label','Abrir opções da conta');accountButton.title='Conta';}
  if(isAdmin&&!currentUser){
    document.querySelector('#auth-logout')?.remove();
    document.querySelector('#account-dialog')?.insertAdjacentHTML('beforeend','<div class="dialog-actions admin-account-options"><button class="secondary-button" id="account-admin-logout" type="button">Sair do administrador</button></div>');
  }
  bindEvents();
}

function renderSong(song, editable = false) {
  const inPractice=practiceItems.some(item=>item.songId===song.id);
  const backLabel='VOLTAR';
  const canRequest=!editable&&(isAdmin||userRoles(currentUser).some(role=>['member','editor','minister','admin'].includes(role)));
  const songHelp=!editable?renderSessionInfo('song-session-help','Ferramentas desta música',[
    'Use a estrela para adicionar ou remover esta música da sua lista de Prática.',
    'O botão de alerta envia uma sugestão de correção de letra ou cifra aos administradores.',
    'Escolha o tom e o instrumento; clique numa cifra para abrir seu desenho e ouvir o acorde.',
    'Tela cheia mantém somente a letra e as cifras para facilitar a execução.'
  ],[
    'Use a estrela para montar sua lista pessoal de Prática.',
    'O alerta também permite que administradores registrem correções para acompanhamento na aba Solicitações.',
    'Esta página é o resultado publicado. Para alterações permanentes, use a aba Editar.'
  ]):'';
  const detectedOriginal = originalKeyFromFirstPhrase(song,song.originalKey || 'C');
  const original = keys.includes(detectedOriginal) ? detectedOriginal : 'C';
  if (!keys.includes(targetKey)) targetKey = original;
  const shift = intervalBetween(targetKey, original);
  const preferFlats = ['F', 'Eb', 'Ab', 'Bb', 'Db'].includes(targetKey);
  const lines = String(song.text || '').split('\n');
  const notes = [...(song.chords || [])].map((chord, sourceIndex) => ({ ...chord, sourceIndex })).sort((a,b) => a.line - b.line || a.position - b.position);
  const partAt = i => song.parts?.[i] ?? "Estrofe";
  const verse = lines.map((line, lineNo) => {
    const lineChords = notes.filter((chord) => chord.line === lineNo);
    const chordStackWidths = new Map();
    const heading = partAt(lineNo) && (lineNo === 0 || partAt(lineNo) !== partAt(lineNo - 1)) ? '<h3 class="part-heading">'+esc(partAt(lineNo))+'</h3>' : '';
    return `${heading}<div class="lyric-line ${line.trim() ? '' : 'blank-line'}"><div class="chord-row">${lineChords.map((chord) => {
      const displayed = transposeChord(chord.symbol, shift, preferFlats);
      const baseLeft = chordX(chord,line,measureTextPx,song.bold?.[lineNo]);
      const stackKey = String(Math.round(baseLeft));
      const left = baseLeft + (chordStackWidths.get(stackKey) || 0);
      chordStackWidths.set(stackKey, (chordStackWidths.get(stackKey) || 0) + measureTextPx(displayed) + 7);
      return `<button class="chord-mark" style="--chord-left:${left}px" data-chord="${esc(chord.symbol)}" data-chord-index="${chord.sourceIndex}" aria-label="Consultar ${esc(displayed)}">${esc(displayed)}</button>`;
    }).join('')}</div><div class="lyric-text" data-line="${lineNo}">${lyricHtml(line,song.bold?.[lineNo],esc) || '&nbsp;'}</div></div>`;
  }).join('');
  const activeService=servicePresentationMode?serviceEvents.find(item=>item.id===activeServiceId):null;
  if(activeService){
    const position=activeService.songIds.indexOf(song.id);
    const hasPrevious=position>0,hasNext=position>=0&&position<activeService.songIds.length-1;
    const presentationName=activeService.type==='rehearsal'?'ensaio':'culto';
    return `<section class="service-presentation" aria-label="Modo ${presentationName}"><header class="service-presentation-header"><div><span>MODO ${presentationName.toLocaleUpperCase('pt-BR')}</span><h1>${esc(song.title)}</h1></div><button class="service-presentation-close" id="service-presentation-close" type="button" aria-label="Fechar modo ${presentationName}">×</button></header><main class="service-presentation-body ${servicePresentationTransition?`transition-${servicePresentationTransition}`:''}">${song.notes?`<aside class="service-presentation-notes"><strong>Orientações:</strong> ${esc(song.notes).replace(/\n/g,'<br>')}</aside>`:''}<article class="service-presentation-score" style="--reader-scale:${readerScale}">${verse||'<div class="empty-lyrics">Esta música ainda não tem letra.</div>'}</article></main><footer class="service-presentation-footer"><button type="button" data-service-presentation-move="-1" ${hasPrevious?'':'disabled'}><span aria-hidden="true">←</span> Anterior</button><div class="service-presentation-center"><span>${position+1} de ${activeService.songIds.length}</span><div class="service-presentation-scale" aria-label="Tamanho da letra e das cifras"><button type="button" data-reader-scale="-1" aria-label="Diminuir letra e cifras">A−</button><button type="button" data-reader-scale="1" aria-label="Aumentar letra e cifras">A＋</button></div></div><button type="button" data-service-presentation-move="1" ${hasNext?'':'disabled'}>Próxima <span aria-hidden="true">→</span></button></footer></section>`;
  }
  return `<section class="song-page ${editable ? 'editable-song' : 'read-only-song'}">
    <div class="song-topline"><button class="back-to-list" id="back-list" type="button"><span class="back-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M14.5 5 7.5 12l7 7M8 12h10"/></svg></span><span>${backLabel}</span></button><div class="song-top-actions">${editable?`<button class="icon-button" id="edit-song" title="Editar música inteira">${uiIcon('pencil')}</button><button class="icon-button song-delete-button" id="delete-song" title="Remover da biblioteca">${uiIcon('trash')}</button>`:`<button class="song-action-button practice-star ${inPractice?'active':''}" id="practice-toggle" type="button" aria-label="${inPractice?'Remover da prática':'Adicionar à prática'}" title="${inPractice?'Remover da prática':'Adicionar à prática'}">${starIcon(inPractice)}</button>${canRequest?'<button class="song-action-button request-adjustment" id="request-adjustment" type="button" aria-label="Sugerir correção" title="Sugerir correção"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 9v5M12 17.2v.1"/></svg></button>':''}${songHelp}`}</div></div>
    <h1 class="song-title">${esc(song.title)}</h1>
    ${song.bpm ? `<div class="song-primary-meta"><span class="bpm-display">♩ ${Number(song.bpm)} BPM</span></div>` : ''}
    ${song.audio?.url ? `<section class="song-reference-audio"><div><strong>Áudio de referência</strong><small>${esc(song.audio.name || 'Áudio da música')}</small></div><audio controls preload="metadata" src="${esc(song.audio.url)}">Seu navegador não conseguiu reproduzir este áudio.</audio></section>` : ''}
    ${song.notes?`<details class="song-orientations"><summary>Comentários e orientações</summary><p>${esc(song.notes).replace(/\n/g,'<br>')}</p></details>`:''}\n    ${song.youtubeUrl?`<section class="song-youtube-player"><iframe src="${esc(youtubeEmbedUrl(song.youtubeUrl))}" title="Vídeo do YouTube" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></section>`:''}
    <section class="play-tools"><div class="tool-group key-group">${editable ? `<label><span class="tool-label">Tom original</span><select id="original-key" aria-label="Tom original">${keys.map((key) => `<option ${key === original ? 'selected' : ''}>${key}</option>`).join('')}</select></label>` : `<span class="original-key-display"><span class="tool-label">Tom original</span><strong>${esc(original)}</strong></span>`}<span class="key-arrow">→</span><label><span class="tool-label">Tom para tocar</span><select id="target-key" aria-label="Tom para tocar">${keys.map((key) => `<option ${key === targetKey ? 'selected' : ''}>${key}</option>`).join('')}</select></label></div>${!editable?`<div class="reader-scale-controls"><span class="tool-label">Tamanho</span><button class="icon-button" data-reader-scale="-1" aria-label="Diminuir letra e cifras">A−</button><button class="icon-button" data-reader-scale="1" aria-label="Aumentar letra e cifras">A＋</button></div>`:''}<label class="instrument-select"><span class="tool-label">Meu instrumento</span><select id="instrument"><option value="violao" ${selectedInstrument==='violao'?'selected':''}>Violão / guitarra</option><option value="teclado" ${selectedInstrument==='teclado'?'selected':''}>Teclado</option></select></label></section>
    <article class="lyrics-card"><div class="lyrics-card-head"><span>LETRA E CIFRA</span><strong class="fullscreen-song-title">${esc(song.title)}</strong><div class="lyrics-head-actions">${!editable?'<button class="text-button fullscreen-score" id="fullscreen-score" type="button" aria-label="Exibir letra em tela cheia">⛶ Tela cheia</button><button class="fullscreen-close" id="fullscreen-close" type="button" aria-label="Sair da tela cheia">×</button>':''}${editable ? '<button class="text-button" id="edit-inline">Editar tudo</button>' : ''}</div></div>${song.notes?`<div class="fullscreen-orientations"><strong>Orientações:</strong> ${esc(song.notes).replace(/\n/g,'<br>')}</div>`:''}${lines.length ? `<div class="lyrics-content" style="--reader-scale:${readerScale}">${verse}</div>` : `<div class="empty-lyrics">${editable ? 'Esta música ainda não tem letra. Dê dois cliques nesta área ou use “Editar tudo” para adicionar o conteúdo.' : 'Esta música ainda não tem letra.'}</div>`}</article>
    <p class="saved-note">Cifras originais preservadas · ${shift ? `Exibindo transposição de ${shift > 0 ? '+' : ''}${shift} semitom(ns)` : 'Tom original'}</p>
    <footer class="song-secondary-info"><span class="meta-pill">${song.sourceType ? `Importada de ${esc(song.sourceType.toUpperCase())}` : 'Cifra cadastrada'}</span>${song.sourceTone ? '<span>Tom informado na origem: '+esc(song.sourceTone)+'</span>' : ''}${song.updatedAt ? `<span>Atualizada em ${fmtDate(song.updatedAt)}</span>` : ''}</footer>
  </section>`;
}

function instrumentName(value) { return ({ violao:'violão/guitarra', teclado:'teclado' })[value] || 'instrumento'; }
function keyIndex(key) { const index = rootIndex(key); return index < 0 ? 0 : index; }

async function setPractice(songId,add){
  const response=await fetch(`/api/practice/${encodeURIComponent(songId)}`,{method:add?'POST':'DELETE'});
  if(!response.ok){const result=await response.json().catch(()=>({}));throw new Error(result.error||'Não foi possível atualizar a lista de prática.');}
  if(add)practiceItems=await response.json();else practiceItems=practiceItems.filter(item=>item.songId!==songId);
}
async function savePracticeOrder(ids){
  const response=await fetch('/api/practice/order',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({songIds:ids})});
  const result=await response.json();if(!response.ok)throw new Error(result.error||'Não foi possível salvar a ordem.');practiceItems=result;
}
// Na Vercel, arquivos vão direto do navegador para o Vercel Blob (o servidor só
// aceita até 4,5 MB por requisição). Localmente, o envio continua pelo servidor.
let storageModeRequest=null;
function serverStorageMode(){
  storageModeRequest ||= fetch('/api/health').then(response=>response.ok?response.json():{}).then(info=>info.storage||'local').catch(()=>'local');
  return storageModeRequest;
}
async function directUpload(file,kind){
  if(!file||await serverStorageMode()!=='blob')return null;
  const {upload}=await import('@vercel/blob/client');
  const extension=(String(file.name||'').match(/\.[A-Za-z0-9]{1,8}$/)?.[0]||'').toLowerCase();
  const pathname=`${kind==='import'?'import':`media/${kind}`}/${crypto.randomUUID()}${extension}`;
  const blob=await upload(pathname,file,{access:'public',handleUploadUrl:'/api/blob/upload',clientPayload:JSON.stringify({kind}),multipart:file.size>8*1024*1024,contentType:file.type||undefined});
  return {blobUrl:blob.url,name:file.name,type:file.type,size:file.size};
}

async function apiResult(response,fallback='Não foi possível concluir esta ação.'){
  const type=response.headers.get('content-type')||'';
  if(!type.includes('application/json'))return {error:fallback};
  return response.json().catch(()=>({error:fallback}));
}
async function refreshServiceEvents(){
  const response=await fetch('/api/services');
  const result=await apiResult(response,'Não foi possível atualizar os cultos.');
  if(!response.ok)throw new Error(result.error);
  serviceEvents=result;render();
}
async function saveServiceEvent(event){
  event.preventDefault();
  const form=document.querySelector("#service-form"),limited=form?.dataset.limited==="true",existing=serviceEvents.find(item=>item.id===editingServiceId);
  const errorBox=document.querySelector("#service-error"),date=document.querySelector("#service-date")?.value||existing?.date;
  const songIds=[...document.querySelectorAll("[name=service-song]:checked")].map(input=>input.value),selectedIds=new Set(songIds);
  const songKeys=Object.fromEntries([...document.querySelectorAll("[data-service-key]")].filter(select=>selectedIds.has(select.dataset.serviceKey)).map(select=>[select.dataset.serviceKey,select.value]));
  const songCategories=Object.fromEntries([...document.querySelectorAll("[data-service-category]")].filter(select=>selectedIds.has(select.dataset.serviceCategory)).map(select=>[select.dataset.serviceCategory,select.value]));
  const ministerId=document.querySelector("#service-minister")?.value||"",location=document.querySelector("#service-location")?.value.trim()||"",serviceTime=document.querySelector("#service-time")?.value||"18:00",rehearsalAt=document.querySelector("#service-rehearsal")?.value||"",type=form?.dataset.eventType||"cult",description=document.querySelector("#service-description")?.value.trim()||"";
  const submit=event.submitter;if(submit)submit.disabled=true;
  try{
    const payload=limited?{songIds,songKeys,songCategories}:{type,description,location,date,serviceTime,rehearsalAt,ministerId,songIds,songKeys,songCategories};
    const response=await fetch(editingServiceId?"/api/services/"+encodeURIComponent(editingServiceId):"/api/services",{method:editingServiceId?"PATCH":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    const result=await apiResult(response,"Não foi possível salvar o evento.");if(!response.ok)throw new Error(result.error||"Não foi possível salvar o evento.");
    if(editingServiceId)serviceEvents=serviceEvents.map(item=>item.id===result.id?result:item);else serviceEvents=[...serviceEvents,result].sort((a,b)=>a.date.localeCompare(b.date));
    editingServiceId=null;render();showToast((type==="rehearsal"?"Ensaio":type==="meeting"?"Reunião":"Culto")+" salvo e atualizado para todos.");
  }catch(error){if(errorBox)errorBox.textContent=error.message;if(submit)submit.disabled=false;}
}

function moveWithinActiveService(offset){
  const service=serviceEvents.find(item=>item.id===activeServiceId);
  if(!service)return false;
  const currentIndex=service.songIds.indexOf(selectedId),nextIndex=currentIndex+offset;
  if(currentIndex<0||nextIndex<0||nextIndex>=service.songIds.length)return false;
  const nextId=service.songIds[nextIndex],song=songs.find(item=>item.id===nextId);
  if(!song)return false;
  selectedId=nextId;
  targetKey=serviceSongKey(service,song);
  servicePresentationTransition=offset>0?'next':'previous';
  render();
  servicePresentationTransition='';
  document.querySelector('.service-presentation-body,.lyrics-card')?.scrollTo({top:0,behavior:'instant'});
  return true;
}

function closeServicePresentation(){
  servicePresentationMode=false;
  servicePresentationTransition='';
  selectedId=null;
  openServiceId=activeServiceId;
  targetKey='';
  render();
}

function bindHoldReorder(container, selector, datasetKey, commit) {
  if (!container) return;
  let pendingRow=null,activeRow=null,dragPreview=null,holdTimer=0,startX=0,startY=0,inputMode='',suppressClickUntil=0,dragOffsetY=0;
  const rows=()=>[...container.querySelectorAll(selector)];
  const renumber=()=>rows().forEach((row,index)=>{const number=row.querySelector('.order-number');if(number)number.textContent=String(index+1);});
  const cancelPending=()=>{clearTimeout(holdTimer);holdTimer=0;pendingRow=null;};
  const animateReflow=before=>{
    rows().filter(row=>row!==activeRow).forEach(row=>{
      const oldTop=before.get(row),newTop=row.getBoundingClientRect().top,delta=oldTop==null?0:oldTop-newTop;
      if(Math.abs(delta)>1)row.animate?.([{transform:`translateY(${delta}px)`},{transform:'translateY(0)'}],{duration:190,easing:'cubic-bezier(.22,.75,.22,1)'});
    });
  };
  const activate=()=>{
    if(!pendingRow||activeRow)return;
    clearTimeout(holdTimer);holdTimer=0;activeRow=pendingRow;pendingRow=null;
    const rect=activeRow.getBoundingClientRect();
    dragOffsetY=Math.max(10,Math.min(rect.height-10,startY-rect.top));
    const previewItem=activeRow.cloneNode(true);
    previewItem.classList.add('reorder-preview-item');
    previewItem.removeAttribute('id');
    dragPreview=document.createElement('div');
    dragPreview.className='reorder-drag-preview service-event-card';
    dragPreview.appendChild(previewItem);
    Object.assign(dragPreview.style,{position:'fixed',left:`${rect.left}px`,top:`${rect.top}px`,width:`${rect.width}px`,height:`${rect.height}px`,margin:'0',zIndex:'10020',pointerEvents:'none'});
    document.body.appendChild(dragPreview);
    activeRow.classList.add('reorder-origin');
    activeRow.style.visibility='hidden';
    document.body.classList.add('reordering');navigator.vibrate?.(25);
  };
  const begin=(row,x,y,mode)=>{
    cancelPending();pendingRow=row;startX=x;startY=y;inputMode=mode;
    holdTimer=setTimeout(activate,320);
  };
  const move=(x,y,event)=>{
    if(!activeRow&&pendingRow){
      const distance=Math.hypot(x-startX,y-startY);
      if(inputMode==='mouse'&&distance>4)activate();
      else if(inputMode==='touch'&&distance>10){cancelPending();return;}
    }
    if(!activeRow)return;
    event?.preventDefault();
    dragPreview.style.top=`${Math.max(4,Math.min(window.innerHeight-dragPreview.offsetHeight-4,y-dragOffsetY))}px`;
    if(y<82)window.scrollBy({top:-12,behavior:'auto'});
    else if(y>window.innerHeight-82)window.scrollBy({top:12,behavior:'auto'});
    const target=document.elementFromPoint(x,y)?.closest(selector);
    if(!target||target===activeRow||target.parentElement!==container)return;
    const rect=target.getBoundingClientRect();
    const before=new Map(rows().filter(row=>row!==activeRow).map(row=>[row,row.getBoundingClientRect().top]));
    const reference=y<rect.top+rect.height/2?target:target.nextSibling;
    if(reference===activeRow||reference===activeRow.nextSibling)return;
    target.parentElement.insertBefore(activeRow,reference);
    animateReflow(before);
  };
  const restoreActiveRow=()=>{
    if(!activeRow)return;
    dragPreview?.remove();dragPreview=null;
    activeRow.classList.remove('reorder-origin');
    activeRow.style.removeProperty('visibility');
    document.body.classList.remove('reordering');
  };
  const finish=async(event)=>{
    clearTimeout(holdTimer);holdTimer=0;
    if(!activeRow){pendingRow=null;return;}
    event?.preventDefault();suppressClickUntil=Date.now()+500;
    restoreActiveRow();
    const ids=rows().map(row=>row.dataset[datasetKey]);
    renumber();activeRow=null;pendingRow=null;
    try{await commit(ids);}catch(error){showToast(error.message||'Não foi possível salvar a nova ordem.');render();}
  };
  const onMouseMove=event=>move(event.clientX,event.clientY,event);
  const onMouseUp=event=>{window.removeEventListener('mousemove',onMouseMove);window.removeEventListener('mouseup',onMouseUp);finish(event);};
  container.addEventListener('click',event=>{if(Date.now()<suppressClickUntil){event.preventDefault();event.stopImmediatePropagation();}},true);
  container.addEventListener('mousedown',event=>{if(event.button!==0||event.target.closest('[data-no-reorder],input,select,textarea,a'))return;const row=event.target.closest(selector);if(row){begin(row,event.clientX,event.clientY,'mouse');window.addEventListener('mousemove',onMouseMove);window.addEventListener('mouseup',onMouseUp);}});
  container.addEventListener('touchstart',event=>{if(event.target.closest('[data-no-reorder],input,select,textarea,a'))return;const row=event.target.closest(selector),touch=event.touches[0];if(row&&touch)begin(row,touch.clientX,touch.clientY,'touch');},{passive:true});
  container.addEventListener('touchmove',event=>{const touch=event.touches[0];if(touch)move(touch.clientX,touch.clientY,event);},{passive:false});
  container.addEventListener('touchend',finish,{passive:false});
  container.addEventListener('touchcancel',()=>{if(activeRow){restoreActiveRow();activeRow=null;}cancelPending();});
}

function bindLessonQuizEditor(){
  document.querySelector('[data-quiz-add]')?.addEventListener('click',()=>{
    const list=document.querySelector('.lesson-editor-quiz-list');
    if(!list)return;
    const index=list.querySelectorAll('[data-quiz-row]').length;
    list.insertAdjacentHTML('beforeend',renderLessonQuizEditorItem({},index));
  });
  document.querySelector('.lesson-editor-quiz-list')?.addEventListener('click',event=>{
    const remove=event.target.closest('[data-quiz-remove]');
    if(!remove)return;
    event.preventDefault();
    const row=remove.closest('[data-quiz-row]');
    if(!row)return;
    row.remove();
    document.querySelectorAll('.lesson-editor-quiz-list [data-quiz-row]').forEach((item,index)=>{
      const number=item.querySelector('.lesson-editor-quiz-head>span');
      if(number)number.textContent=String(index+1).padStart(2,'0');
    });
  });
  document.querySelector('.lesson-editor-quiz-list')?.addEventListener('click',event=>{
    const add=event.target.closest('[data-quiz-add-option]');
    if(!add)return;
    event.preventDefault();
    const row=add.closest('[data-quiz-row]');
    const optionsWrap=add.closest('.lesson-quiz-options');
    const answer=row?.querySelector('.lesson-quiz-answer');
    if(!row||!optionsWrap||!answer)return;
    const count=optionsWrap.querySelectorAll('.lesson-quiz-option').length;
    const input=document.createElement('input');
    input.className='lesson-quiz-option';
    input.required=true;
    input.placeholder=`Alternativa ${count+1}`;
    optionsWrap.insertBefore(input,add);
    const option=document.createElement('option');
    option.value=String(count);
    option.textContent=`Alternativa ${count+1}`;
    answer.appendChild(option);
  });
}

function bindEvents() {
  // Garante a importação mesmo se outro editor opcional interromper os demais listeners.
  if (!document.documentElement.dataset.importUrlDelegated) {
    document.addEventListener('click', event => {
      const button = event.target.closest?.('#import-url-submit');
      if (!button) return;
      event.preventDefault();
      void importFromUrl(false);
    }, true);
    document.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.target?.id !== 'import-url') return;
      event.preventDefault();
      void importFromUrl(false);
    }, true);
    document.documentElement.dataset.importUrlDelegated = 'true';
  }
    applyBranding(isAdmin);
  bindLessonQuizEditor();
  document.querySelector('.app-shell')?.addEventListener('click',event=>{
    let changed=false;
    const clickedOutsideMobileMenu=document.body.classList.contains('mobile-menu-open')&&!event.target.closest('.main-nav,.menu-toggle');
    if(clickedOutsideMobileMenu){
      document.body.classList.remove('mobile-menu-open');
      document.querySelector('#menu-toggle')?.setAttribute('aria-expanded','false');
    }
    if(adminMenuOpen&&!event.target.closest('.nav-group')){adminMenuOpen='';changed=true;}
    if(notificationOpen&&!event.target.closest('.notification-center')){notificationOpen=false;changed=true;}
    if(changed)render();
  });
  document.querySelectorAll('[data-lesson-open]').forEach(button=>button.addEventListener('click',event=>{const edit=event.target.closest('[data-lesson-edit]');if(edit){event.preventDefault();event.stopPropagation();editingLessonId=edit.dataset.lessonEdit;selectedLessonId=null;render();return;}if(event.target.closest('[data-lesson-delete]'))return;const lesson=lessons.find(item=>item.id===button.dataset.lessonOpen);if(!lesson)return;if(lesson.unlocked===false)return showToast('Conclua a aula anterior para desbloquear esta aula.');selectedLessonId=lesson.id;render();}));
  document.querySelector('#lessons-back')?.addEventListener('click',()=>{selectedLessonId=null;render();});
  document.querySelectorAll('.lesson-open-quiz').forEach(button=>button.addEventListener('click',()=>{activeLessonQuizId=selectedLessonId;render();}));
  document.querySelectorAll('[data-lesson-next]').forEach(button=>button.addEventListener('click',async()=>{const refreshed=await fetch('/api/lessons');if(refreshed.ok)lessons=await refreshed.json();selectedLessonId=button.dataset.lessonNext;render();}));
  document.querySelector('#lesson-quiz-close')?.addEventListener('click',()=>{activeLessonQuizId=null;render();});
  document.querySelector('#lesson-quiz-overlay')?.addEventListener('click',event=>{if(event.target.id==='lesson-quiz-overlay'){activeLessonQuizId=null;render();}});
  document.querySelector('#new-lesson')?.addEventListener('click',()=>{editingLessonId='new';render();});
  document.querySelector('#lesson-admin-instrument')?.addEventListener('change',event=>{lessonAdminInstrument=event.target.value;localStorage.setItem('house-lesson-instrument',lessonAdminInstrument);selectedLessonId=null;editingLessonId=null;render();});
  document.querySelector('#lesson-editor-close')?.addEventListener('click',()=>{editingLessonId=null;render();});
  document.querySelector('#lesson-editor-cancel')?.addEventListener('click',()=>{editingLessonId=null;render();});
  document.querySelectorAll('[data-lesson-edit]').forEach(button=>button.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();editingLessonId=button.dataset.lessonEdit;render();}));
  document.querySelectorAll('[data-lesson-delete]').forEach(button=>button.addEventListener('click',async event=>{event.preventDefault();event.stopPropagation();if(!confirm('Excluir esta aula e seu conteúdo?'))return;const response=await fetch(`/api/admin/lessons/${encodeURIComponent(button.dataset.lessonDelete)}`,{method:'DELETE'});const result=await apiResult(response);if(!response.ok)return showToast(result.error||'Não foi possível excluir a aula.');lessons=lessons.filter(item=>item.id!==button.dataset.lessonDelete);render();showToast('Aula excluída.');}));
  document.querySelector('#lesson-editor-form')?.addEventListener('mouseup',saveLessonSelection);
  document.querySelector('#lesson-editor-form')?.addEventListener('keyup',saveLessonSelection);
  const lessonToolbar=document.querySelector('.lesson-editor-toolbar');
  if(lessonToolbar&&!document.querySelector('#lesson-image-size')){
    const imageSizeLabel=document.createElement('label');
    imageSizeLabel.className='lesson-image-size-control';
    imageSizeLabel.innerHTML='<span>Tamanho da imagem <output id="lesson-image-size-value">100%</output></span><input id="lesson-image-size" type="range" min="20" max="100" step="5" value="100" disabled>';
    lessonToolbar.insertBefore(imageSizeLabel,lessonToolbar.querySelector('[data-editor-insert="media"]'));
  }
  document.querySelectorAll('[data-editor-surface]').forEach(surface=>{
    surface.querySelectorAll('img').forEach(image=>image.addEventListener('click',event=>{
      event.preventDefault();event.stopPropagation();selectedLessonImage=image;
      const width=Math.round(parseFloat(image.style.width||'100'))||100,size=document.querySelector('#lesson-image-size');
      if(size){size.disabled=false;size.value=String(Math.max(20,Math.min(100,width)));document.querySelector('#lesson-image-size-value').textContent=`${size.value}%`;}
    }));
    surface.addEventListener('paste',async event=>{
      const item=[...(event.clipboardData?.items||[])].find(entry=>entry.type.startsWith('image/'));
      if(!item)return;
      event.preventDefault();saveLessonSelection();
      const error=document.querySelector('#lesson-editor-error');
      try{
        const file=item.getAsFile();
        if(!file)throw new Error('Não foi possível ler a imagem da área de transferência.');
        const uploaded=await uploadLessonMediaFile(file);
        restoreLessonSelection();surface.focus();
        document.execCommand('insertHTML',false,`<p><img class="lesson-inline-image" src="${esc(uploaded.url)}" alt="Imagem colada" style="width:100%;max-width:100%;height:auto"></p>`);
        const images=surface.querySelectorAll('img.lesson-inline-image');
        const image=images[images.length-1];
        if(image){
          selectedLessonImage=image;
          image.addEventListener('click',event=>{
            event.preventDefault();event.stopPropagation();selectedLessonImage=image;
            const size=document.querySelector('#lesson-image-size');
            if(size){size.disabled=false;size.value=String(Math.max(20,Math.min(100,Math.round(parseFloat(image.style.width||'100'))||100)));document.querySelector('#lesson-image-size-value').textContent=`${size.value}%`;}
          });
        }
      }catch(err){if(error)error.textContent=err.message||'Não foi possível colar a imagem.';}
    });
  });
  document.querySelector('#lesson-image-size')?.addEventListener('input',event=>{
    if(!selectedLessonImage)return;
    const value=Math.max(20,Math.min(100,Number(event.target.value)||100));
    selectedLessonImage.style.width=`${value}%`;selectedLessonImage.style.maxWidth='100%';selectedLessonImage.style.height='auto';
    const output=document.querySelector('#lesson-image-size-value');if(output)output.textContent=`${value}%`;
  });
  document.querySelector('#lesson-editor-form')?.addEventListener('dblclick',event=>{if(!event.target.closest('[data-editor-surface]'))return;saveLessonSelection();document.querySelector('#lesson-media-popover')?.removeAttribute('hidden');});
  document.querySelectorAll('[data-editor-command]').forEach(button=>button.addEventListener('mousedown',event=>event.preventDefault()));
  document.querySelectorAll('[data-editor-command]').forEach(button=>button.addEventListener('click',()=>{restoreLessonSelection();document.execCommand('styleWithCSS',false,true);document.execCommand(button.dataset.editorCommand,false,null);saveLessonSelection();}));
  document.querySelector('#lesson-inline-size')?.addEventListener('change',event=>applyLessonSelectionSize(event.target.value));
  document.querySelector('#lesson-inline-color')?.addEventListener('input',event=>{restoreLessonSelection();document.execCommand('styleWithCSS',false,true);document.execCommand('foreColor',false,event.target.value);saveLessonSelection();});
  document.querySelector('[data-editor-insert="media"]')?.addEventListener('click',()=>{saveLessonSelection();document.querySelector('#lesson-media-popover')?.removeAttribute('hidden');});
  document.querySelectorAll('[data-lesson-media-close]').forEach(button=>button.addEventListener('click',()=>document.querySelector('#lesson-media-popover')?.setAttribute('hidden','')));
  document.querySelector('[data-lesson-media-submit]')?.addEventListener('click',async()=>{const error=document.querySelector('#lesson-media-error');try{const type=document.querySelector('#lesson-inline-media-type')?.value||'image';const file=document.querySelector('#lesson-inline-media-file')?.files?.[0];let url=document.querySelector('#lesson-inline-media-url')?.value.trim()||'';if(file){const uploaded=await uploadLessonMediaFile(file);url=uploaded.url;}if(!url)throw new Error('Informe uma URL ou escolha um arquivo.');if(type==='youtube'&&!youtubeEmbedUrl(url))throw new Error('Informe um link válido do YouTube.');restoreLessonSelection();const surface=lessonEditorSurface();surface?.focus();let html=type==='youtube'?`<p><a href="${esc(url)}" target="_blank" rel="noopener">Vídeo do YouTube</a></p>`:type==='image'?`<p><img src="${esc(url)}" alt="Mídia da aula"></p>`:`<p><video controls src="${esc(url)}"></video></p>`;document.execCommand('insertHTML',false,html);document.querySelector('#lesson-media-popover')?.setAttribute('hidden','');}catch(err){if(error)error.textContent=err.message||'Não foi possível inserir a mídia.';}});
  document.querySelector('#lesson-editor-form')?.addEventListener('submit',async event=>{event.preventDefault();const id=event.currentTarget.dataset.lessonId,current=lessons.find(item=>item.id===id),external=lessonExternalMediaPayload(),externalFile=document.querySelector('#lesson-external-media-file')?.files?.[0];try{if(externalFile){const uploaded=await uploadLessonMediaFile(externalFile);external.url=uploaded.url;external.type=uploaded.type?.startsWith('video/')?'video':'image';}const payload={instrument:document.querySelector('#lesson-instrument')?.value||'violao',title:document.querySelector('#lesson-title')?.value.trim(),description:document.querySelector('#lesson-description')?.value.trim(),order:Number(document.querySelector('#lesson-order')?.value)||lessons.length+1,requiresPractical:Boolean(document.querySelector('#lesson-practical')?.checked),contentHtml:lessonEditorHtml('lesson-content-editor'),exerciseHtml:lessonEditorHtml('lesson-exercise-editor'),externalMedia:external,quiz:collectLessonQuizFromEditor()};if(current?.materials)payload.materials=current.materials;const response=await fetch(id?`/api/admin/lessons/${encodeURIComponent(id)}`:'/api/admin/lessons',{method:id?'PATCH':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const result=await apiResult(response);if(!response.ok)throw new Error(result.error||'Não foi possível salvar a aula.');const refreshed=await fetch('/api/lessons');lessons=refreshed.ok?await refreshed.json():(id?lessons.map(item=>item.id===id?result:item):[...lessons,result]);editingLessonId=null;render();showToast('Aula salva.');}catch(err){const error=document.querySelector('#lesson-editor-error');if(error)error.textContent=err.message||'Não foi possível salvar a aula.';}});
  document.querySelector('#lesson-quiz-form')?.addEventListener('submit',async event=>{event.preventDefault();const lessonId=event.currentTarget.dataset.lessonId,lesson=lessons.find(item=>item.id===lessonId),answers=(lesson?.quiz||[]).map((_,index)=>Number(document.querySelector(`[name="lesson-answer-${index}"]:checked`)?.value));const response=await fetch(`/api/lessons/${encodeURIComponent(lessonId)}/quiz`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({answers})});const result=await apiResult(response);if(!response.ok){document.querySelector('#lesson-quiz-error').textContent=result.error||'Não foi possível enviar o quiz.';return;}const refreshed=await fetch('/api/lessons');lessons=refreshed.ok?await refreshed.json():lessons.map(item=>item.id===lessonId?result.lesson:item);activeLessonQuizId=null;render();showToast(result.completed?'Aula concluída!':`Você acertou ${result.score}%. Aguarde a liberação da prova prática.`);});
  document.querySelectorAll('[data-lesson-approve]').forEach(button=>button.addEventListener('click',async event=>{event.preventDefault();event.stopPropagation();const response=await fetch(`/api/admin/lessons/${encodeURIComponent(button.dataset.lessonApprove)}/approve/${encodeURIComponent(button.dataset.lessonStudent)}`,{method:'POST'});const result=await apiResult(response);if(!response.ok)return showToast(result.error||'Não foi possível liberar a próxima aula.');const responseLessons=await fetch('/api/lessons');if(responseLessons.ok)lessons=await responseLessons.json();render();showToast('Próxima aula liberada para o aluno.');}));
  document.querySelectorAll('[data-page]').forEach((button) => button.addEventListener('click', async (event) => { event.preventDefault(); adminMenuOpen=''; notificationOpen=false; document.body.classList.remove('mobile-menu-open'); currentPage = button.dataset.page; selectedId = null; activeServiceId = null; servicePresentationMode=false; query = ''; activeLetter = ''; targetKey = ''; if(currentPage==='audit'&&isAdmin){const response=await fetch('/api/admin/audit');if(response.ok)auditEntries=await response.json();} render(); }));
  document.querySelectorAll('[data-nav-group]').forEach(button=>button.addEventListener('click',()=>{adminMenuOpen=adminMenuOpen===button.dataset.navGroup?'':button.dataset.navGroup;render();document.body.classList.add('mobile-menu-open');}));
  document.querySelector('#notification-toggle')?.addEventListener('click',()=>{notificationOpen=!notificationOpen;render();});
  document.querySelectorAll('[data-notification]').forEach(button=>button.addEventListener('click',async()=>{
    await fetch(`/api/notifications/${encodeURIComponent(button.dataset.notification)}`,{method:'POST'});
    notifications=notifications.map(item=>item.id===button.dataset.notification?{...item,read:true}:item);
    const page=button.dataset.notificationPage||((button.dataset.notificationType==='request')?'requests':(button.dataset.notificationEvent?'services':''));
    if(page==='requests'){
      currentPage='requests';selectedId=null;activeServiceId=null;servicePresentationMode=false;targetKey='';
    }else if(page==='services'){
      currentPage='services';selectedId=null;activeServiceId=null;servicePresentationMode=false;targetKey='';openServiceId=button.dataset.notificationTarget||button.dataset.notificationEvent||null;
      try{const response=await fetch('/api/services');if(response.ok)serviceEvents=await response.json();}catch{}
    }
    notificationOpen=false;render();
  }));
  document.querySelectorAll('[data-revert-audit]').forEach(button=>button.addEventListener('click',async()=>{if(!confirm('Reverter esta alteração? O estado anterior será restaurado.'))return;const response=await fetch(`/api/admin/audit/${encodeURIComponent(button.dataset.revertAudit)}/revert`,{method:'POST'});const result=await apiResult(response);if(!response.ok)return showToast(result.error);await loadLibrary();showToast('Alteração revertida.');}));
  document.querySelectorAll('[data-audit-detail]').forEach(button=>button.addEventListener('click',()=>{selectedAuditId=button.dataset.auditDetail;render();}));
  for(const id of ['audit-detail-close','audit-detail-ok'])document.querySelector(`#${id}`)?.addEventListener('click',()=>{selectedAuditId='';render();});
  document.querySelectorAll('[data-edit-member]').forEach(button=>button.addEventListener('click',()=>{editingMemberId=button.dataset.editMember;render();}));
  for(const id of ['member-edit-close','member-edit-cancel'])document.querySelector(`#${id}`)?.addEventListener('click',()=>{editingMemberId='';render();});
  document.querySelector('#member-delete')?.addEventListener('click',async()=>{
    if(!confirm('Excluir este membro e o cadastro permanentemente?'))return;
    const button=document.querySelector('#member-delete');button.disabled=true;
    try{
      const response=await fetch(`/api/admin/users/${encodeURIComponent(editingMemberId)}`,{method:'DELETE'});const result=await apiResult(response);
      if(!response.ok)throw new Error(result.error||'Não foi possível excluir o cadastro.');
      adminUsers=adminUsers.filter(user=>user.id!==editingMemberId);editingMemberId='';render();showToast('Cadastro excluído.');
    }catch(error){button.disabled=false;showToast(error.message);}
  });
  document.querySelector('#member-edit-form')?.addEventListener('submit',async event=>{event.preventDefault();const payload={name:document.querySelector('#member-edit-name').value.trim(),email:document.querySelector('#member-edit-email').value.trim(),roles:[...document.querySelectorAll('[name="member-edit-role"]:checked')].map(input=>input.value),lessonAccess:Boolean(document.querySelector('#member-edit-lesson-access')?.checked),studentInstrument:document.querySelector('#member-edit-student-instrument')?.value||'',instruments:[...document.querySelectorAll('[name="member-edit-instrument"]:checked')].map(input=>input.value),newPassword:document.querySelector('#member-edit-password').value};const response=await fetch(`/api/admin/users/${encodeURIComponent(editingMemberId)}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const result=await apiResult(response);if(!response.ok){document.querySelector('#member-edit-error').textContent=result.error;return;}adminUsers=adminUsers.map(user=>user.id===result.id?result:user);if(currentUser?.id===result.id){currentUser=result;isAdmin=hasUserRole(result,'admin');}editingMemberId='';render();showToast('Membro atualizado.');});
  document.querySelector('#brand-home')?.addEventListener('click',()=>{
    currentPage=isAdmin?'home':'music';selectedId=null;activeServiceId=null;servicePresentationMode=false;query='';activeLetter='';targetKey='';render();
  });
  document.querySelector('#brand-home')?.addEventListener('dragstart',event=>event.preventDefault());
  document.querySelector('#menu-toggle')?.addEventListener('click', () => {
    const open = document.body.classList.toggle('mobile-menu-open');
    document.querySelector('#menu-toggle')?.setAttribute('aria-expanded',String(open));
  });
  document.querySelector('#mobile-nav-backdrop')?.addEventListener('click', () => {
    document.body.classList.remove('mobile-menu-open');
    document.querySelector('#menu-toggle')?.setAttribute('aria-expanded','false');
  });
  document.querySelectorAll('[data-chord-base]').forEach(button => button.addEventListener('click', () => {
    const base = button.dataset.chordBase;
    const variations = chordCatalogSymbols().filter(symbol => chordBase(symbol) === base);
    chordEditorSymbol = variations.includes(base) ? base : variations[0] || base;
    chordCatalogAdding = false;
    render();
  }));
  document.querySelectorAll('[data-chord-symbol]').forEach(button => button.addEventListener('click', () => { chordEditorSymbol=button.dataset.chordSymbol; chordCatalogAdding=false; render(); }));
  document.querySelectorAll('[data-chord-instrument]').forEach(button => button.addEventListener('click', () => { chordEditorInstrument=button.dataset.chordInstrument; render(); }));
  document.querySelector('#chord-info')?.addEventListener('click',event=>{
    const help=document.querySelector('#chord-help'),open=help?.hasAttribute('hidden');
    if(!help)return;help.toggleAttribute('hidden',!open);event.currentTarget.setAttribute('aria-expanded',String(open));
  });
  document.querySelector('#add-chord-catalog')?.addEventListener('click', () => { chordCatalogAdding=true; render(); document.querySelector('#new-chord-symbol')?.focus(); });
  document.querySelector('#cancel-add-chord')?.addEventListener('click', () => { chordCatalogAdding=false; render(); });
  document.querySelector('#chord-catalog-add-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const symbol = normalizeChordSymbol(document.querySelector('#new-chord-symbol').value);
    const base = chordBase(symbol);
    if (!symbol || !base || !isChord(symbol)) { showToast('Digite uma nomenclatura válida, como Cadd9, F#m7 ou A/C#.'); return; }
    const meta = chordCatalogMeta();
    meta.custom = [...new Set([...meta.custom,symbol])];
    meta.deleted = meta.deleted.filter(item => item !== symbol);
    chordDefinitions = {...chordDefinitions,__catalog:meta};
    chordEditorSymbol=symbol; chordCatalogAdding=false; chordEditorLoadedKey='';
    try { await persistChordLibrary(); render(); showToast(`Acorde ${symbol} adicionado em ${base}.`); }
    catch (error) { showToast(error.message); }
  });
  document.querySelector('#delete-chord-catalog')?.addEventListener('click', async () => {
    const symbol = chordEditorSymbol;
    if (!confirm(`Excluir o acorde “${symbol}” do catálogo de violão e piano?`)) return;
    const meta = chordCatalogMeta();
    meta.custom = meta.custom.filter(item => item !== symbol);
    meta.deleted = [...new Set([...meta.deleted,symbol])];
    const next = {...chordDefinitions,__catalog:meta};
    delete next[symbol];
    chordDefinitions=next;
    const remaining=chordCatalogSymbols();
    chordEditorSymbol=remaining.find(item => chordBase(item)===chordBase(symbol)) || remaining[0] || 'C';
    chordEditorLoadedKey='';
    try { await persistChordLibrary(); render(); showToast(`Acorde ${symbol} removido do catálogo.`); }
    catch (error) { showToast(error.message); }
  });
  const guitarHost = document.querySelector('#guitar-editor-host');
  if (guitarHost) bindGuitarEditor(guitarHost, chordEditorState);
  const pianoHost = document.querySelector('#piano-editor-host');
  if (pianoHost) bindPianoEditor(pianoHost, chordEditorState);
  document.querySelector('#chord-admin-clear')?.addEventListener('click', () => {
    chordEditorState = chordEditorInstrument === 'violao'
      ? {frets:[-1,-1,-1,-1,-1,-1], fingers:[0,0,0,0,0,0], roots:[], barres:[], markers:Array(6).fill('mute'), keys:[]}
      : {keys:[],keyFingers:Array(24).fill(0)};
    render();
  });
  document.querySelector('#chord-admin-save')?.addEventListener('click', saveChordDefinition);
  document.querySelector('#search')?.addEventListener('input', (event) => { query = event.target.value; const pos = event.target.selectionStart; render(); const input = document.querySelector('#search'); input?.focus(); input?.setSelectionRange(pos,pos); });
  document.querySelectorAll('[data-letter]').forEach((button) => button.addEventListener('click', () => { activeLetter = button.dataset.letter; query = ''; selectedId = null; render(); }));
  document.querySelectorAll('[data-song]').forEach((button) => button.addEventListener('click', () => {
    const song=songs.find(item=>item.id===button.dataset.song);
    if(currentPage==='edit'&&canEditSongs()){openEditor(song);return;}
    selectedId=button.dataset.song;
    activeServiceId=button.dataset.serviceId||null;
    targetKey=button.dataset.serviceKey||'';
    render();
  }));
  document.querySelector('#clear-letter')?.addEventListener('click', () => { activeLetter = ''; render(); });
  document.querySelectorAll('[data-edit-song]').forEach((button) => button.addEventListener('click', (event) => { event.stopPropagation(); openEditor(songs.find((song) => song.id === button.dataset.editSong)); }));
  document.querySelectorAll('[data-delete-song]').forEach((button) => button.addEventListener('click', async (event) => { event.stopPropagation(); const song = songs.find((item) => item.id === button.dataset.deleteSong); if (song && confirm(`Remover “${song.title}” desta biblioteca?`)) await deleteSong(song); }));
  document.querySelector('#import-files')?.addEventListener('click', () => document.querySelector('#file-input').click());
  document.querySelector('#import-folder')?.addEventListener('click', () => document.querySelector('#folder-input').click());
  document.querySelector('#import-file-choose')?.addEventListener('click', () => document.querySelector('#file-input')?.click());
  document.querySelector('#file-input')?.addEventListener('change', (event) => importFiles(event.target.files));
  document.querySelector('#folder-input')?.addEventListener('change', (event) => importFiles(event.target.files));
  document.querySelector('#import-file-submit')?.addEventListener('click', () => document.querySelector('#file-input')?.click());
  document.querySelector('#import-paste')?.addEventListener('click', () => importFromUrl(true));
  document.querySelector('#import-audio-search')?.addEventListener('click', event => {
    const input=event.currentTarget,hidden=document.querySelector('#import-audio-song');
    if(hidden?.value){hidden.value='';input.value='';delete input.dataset.selectedSongTitle;input.classList.remove('has-selection');updateImportAudioMatches('',true);}
    else updateImportAudioMatches(input.value,true);
  });
  document.querySelector('#import-audio-search')?.addEventListener('focus', event => updateImportAudioMatches(event.target.value,true));
  document.querySelector('#import-audio-search')?.addEventListener('input', event => {
    const hidden=document.querySelector('#import-audio-song');
    if(hidden?.value){hidden.value='';delete event.target.dataset.selectedSongTitle;event.target.classList.remove('has-selection');}
    updateImportAudioMatches(event.target.value,true);
  });
  document.querySelector('#import-audio-choose')?.addEventListener('click', () => document.querySelector('#import-audio-file')?.click());
  document.querySelector('#import-audio-file')?.addEventListener('change', syncImportAudioState);
  document.querySelector('#import-audio-attach')?.addEventListener('click', attachImportedAudio);
  updateImportAudioMatches(document.querySelector('#import-audio-search')?.value || '',false);
  document.querySelector('#original-key')?.addEventListener('change', async (event) => {
    const song = structuredClone(currentSong());
    if (!isAdmin || !song) return;
    const previous = originalKeyFromFirstPhrase(song,song.originalKey || 'C');
    const next = event.target.value;
    const shift = intervalBetween(next,previous);
    const flats = ['F','Bb','Eb','Ab','Db','Gb'].includes(next);
    if (shift) song.chords.forEach(chord => { chord.symbol = transposeChord(chord.symbol,shift,flats); });
    song.originalKey = originalKeyFromFirstPhrase(song,next);
    targetKey = song.originalKey;
    await saveExisting(song);
  });
  document.querySelector('#target-key')?.addEventListener('change', (event) => { targetKey = event.target.value; render(); });
  document.querySelectorAll('.transpose-step').forEach((button) => button.addEventListener('click', () => { targetKey = spellNote(keyIndex(targetKey || currentSong()?.originalKey || 'C') + Number(button.dataset.step), ['F','Eb','Ab','Bb','Db'].includes(targetKey)); render(); }));
  document.querySelectorAll('[data-reader-scale]').forEach(button=>button.addEventListener('click',()=>{
    readerScale=Math.max(.9,Math.min(1.15,Math.round((readerScale+Number(button.dataset.readerScale)*.05)*100)/100));
    localStorage.setItem('cifras-reader-scale',String(readerScale));render();
  }));
  document.querySelector('#fullscreen-score')?.addEventListener('click',async()=>{
    try{
      if(activeServiceId){document.body.classList.toggle('reader-fullscreen-fallback');return;}
      if(document.fullscreenElement)await document.exitFullscreen();
      else if(document.querySelector('.lyrics-card')?.requestFullscreen)await document.querySelector('.lyrics-card').requestFullscreen();
      else document.body.classList.toggle('reader-fullscreen-fallback');
    }catch{document.body.classList.toggle('reader-fullscreen-fallback');}
  });
  document.querySelector('#fullscreen-close')?.addEventListener('click',async()=>{if(document.fullscreenElement)await document.exitFullscreen();document.body.classList.remove('reader-fullscreen-fallback');});
  if(currentPage==='services'&&activeServiceId){
    const swipeSurface=document.querySelector('.service-presentation-body,.lyrics-card');
    let swipeStart=null;
    swipeSurface?.addEventListener('touchstart',event=>{
      const touch=event.touches[0];
      if(touch)swipeStart={x:touch.clientX,y:touch.clientY};
    },{passive:true});
    swipeSurface?.addEventListener('touchend',event=>{
      if(!swipeStart)return;
      const touch=event.changedTouches[0],dx=touch?touch.clientX-swipeStart.x:0,dy=touch?touch.clientY-swipeStart.y:0;
      swipeStart=null;
      if(!servicePresentationMode&&!document.fullscreenElement&&!document.body.classList.contains('reader-fullscreen-fallback'))return;
      if(dy>85&&Math.abs(dy)>Math.abs(dx)*1.2){if(document.fullscreenElement)document.exitFullscreen();document.body.classList.remove('reader-fullscreen-fallback');closeServicePresentation();return;}
      if(Math.abs(dx)<55||Math.abs(dx)<=Math.abs(dy)*1.25)return;
      moveWithinActiveService(dx<0?1:-1);
    },{passive:true});
  }
  document.querySelector('#service-presentation-close')?.addEventListener('click',closeServicePresentation);
  document.querySelectorAll('[data-service-presentation-move]').forEach(button=>button.addEventListener('click',()=>moveWithinActiveService(Number(button.dataset.servicePresentationMove))));
  document.querySelector('#instrument')?.addEventListener('change', (event) => { selectedInstrument = event.target.value; localStorage.setItem('cifras-instrument', selectedInstrument); render(); });
  for (const id of ['edit-inline','edit-song']) document.getElementById(id)?.addEventListener('click', () => openEditor(currentSong()));
  document.querySelectorAll('[data-chord]').forEach((button) => {
    if (currentPage === 'edit' && canEditSongs()) {
      bindDrag(button, x => button.style.setProperty('--chord-left', x + 'px'), async x => {
        const song = structuredClone(currentSong());
        const chord = song.chords[Number(button.dataset.chordIndex)];
        placeChord(chord,song.text.split('\n')[chord.line] || '',x,measureTextPx,song.bold?.[chord.line]);
        await saveExisting(song);
      });
    }
    button.addEventListener('click', () => {
      if (!canEditSongs() || currentPage !== 'edit') openChord(button.dataset.chord, Number(button.dataset.chordIndex), false);
      else button.focus();
    });
    button.addEventListener('dblclick', (event) => { event.preventDefault(); if (canEditSongs() && currentPage === 'edit') openChord(button.dataset.chord, Number(button.dataset.chordIndex), true); });
  });
  document.querySelectorAll('.lyric-text').forEach((line) => line.addEventListener('dblclick', () => { if (canEditSongs() && currentPage === 'edit') openEditor(currentSong(), Number(line.dataset.line)); }));
  if (canEditSongs() && currentPage === 'edit') {
    document.querySelector('.editable-song .lyrics-content')?.addEventListener('click', event => {
      if (event.target.closest('[data-chord-index], .chord-entry-popover')) return;
      const focused = document.activeElement;
      if (focused?.matches('[data-chord-index]')) focused.blur();
    }, true);
    document.querySelectorAll('.chord-row').forEach(row => bindChordTrack(row, (symbol,offset) => {
      const song = structuredClone(currentSong());
      const lyric = row.parentElement.querySelector('.lyric-text');
      const line = Number(lyric.dataset.line);
      const shift = intervalBetween(targetKey || song.originalKey,song.originalKey);
      const chord = {line,symbol:transposeChord(symbol,-shift,['F','Eb','Ab','Bb','Db'].includes(song.originalKey))};
      placeChord(chord,song.text.split('\n')[line],offset,measureTextPx,song.bold?.[line]);
      if(sameChordAt(song.chords,chord)){
        alert(`A cifra ${symbol} já existe neste ponto da frase.`);
        return;
      }
      song.chords.push(chord);
      saveExisting(song);
    }));
  }
  document.querySelector('#delete-song')?.addEventListener('click', deleteCurrentSong);
  document.querySelector('#close-chord')?.addEventListener('click', () => document.querySelector('#chord-dialog').close());
  document.querySelector('#back-list')?.addEventListener('click', () => { selectedId = null; activeServiceId=null; targetKey=''; render(); });
  document.querySelector('#auth-open')?.addEventListener('click', () => document.querySelector('#auth-dialog').showModal());
  document.querySelector('#auth-close')?.addEventListener('click', () => document.querySelector('#auth-dialog').close());
  document.querySelector('#auth-cancel')?.addEventListener('click', () => document.querySelector('#auth-dialog').close());
  document.querySelector('#auth-form')?.addEventListener('submit', loginAdmin);
  document.querySelector('#auth-logout')?.addEventListener('click', logoutAdmin);
  document.querySelector('#account-admin-logout')?.addEventListener('click', logoutAdmin);
  document.querySelector('#account-open')?.addEventListener('click',()=>document.querySelector('#account-dialog')?.showModal());
  document.querySelector('#account-close')?.addEventListener('click',()=>document.querySelector('#account-dialog')?.close());
  document.querySelector('#account-profile-edit')?.addEventListener('click',()=>{document.querySelector('#account-dialog')?.close();document.querySelector('#profile-dialog')?.showModal();});
  for(const id of ['profile-close','profile-cancel'])document.querySelector(`#${id}`)?.addEventListener('click',()=>document.querySelector('#profile-dialog')?.close());
  document.querySelector('#profile-form')?.addEventListener('submit',submitProfile);
  document.querySelector('#profile-photo')?.addEventListener('change',event=>{
    const file=event.target.files?.[0],preview=document.querySelector('#profile-photo-preview');if(!file||!preview)return;
    const url=URL.createObjectURL(file);preview.innerHTML=`<span class="person-avatar account-profile-avatar"><img src="${url}" alt="Prévia da foto"></span>`;
  });
  document.querySelector('#account-switch')?.addEventListener('click',()=>{accountMode=accountMode==='login'?'register':'login';render();document.querySelector('#account-dialog')?.showModal();});
  document.querySelector('#account-form')?.addEventListener('submit',submitAccount);
  document.querySelector('#account-logout')?.addEventListener('click',logoutAccount);
  document.querySelectorAll('[data-theme-choice]').forEach(button=>button.addEventListener('click',async()=>{
    const choice=button.dataset.themeChoice;if(!validThemePreferences.includes(choice))return;
    applyTheme(choice);
    if(currentUser){try{const response=await fetch('/api/account/theme',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({theme:choice})});if(response.ok)currentUser=await response.json();}catch{}}
    render();document.querySelector('#account-dialog')?.showModal();
  }));
  document.querySelectorAll('[data-help-toggle]').forEach(button=>button.addEventListener('click',event=>{
    event.stopPropagation();
    const popover=document.getElementById(button.dataset.helpToggle),opening=popover?.hidden;
    document.querySelectorAll('.session-info-popover').forEach(item=>item.hidden=true);
    document.querySelectorAll('[data-help-toggle]').forEach(item=>item.setAttribute('aria-expanded','false'));
    if(popover&&opening){popover.hidden=false;button.setAttribute('aria-expanded','true');}
  }));
  document.querySelectorAll('[data-user-role]').forEach(select=>select.addEventListener('change',async()=>{
    const previous=adminUsers.find(user=>user.id===select.dataset.userRole)?.role;
    select.disabled=true;
    try{
      const response=await fetch(`/api/admin/users/${encodeURIComponent(select.dataset.userRole)}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({role:select.value})});
      const user=await response.json();if(!response.ok)throw new Error(user.error||'Não foi possível alterar o cargo.');
      adminUsers=adminUsers.map(item=>item.id===user.id?user:item);
      if(currentUser?.id===user.id){currentUser=user;isAdmin=user.role==='admin';await loadLibrary();}
      else render();
      showToast(`Cargo de ${user.name} atualizado.`);
    }catch(error){select.value=previous;select.disabled=false;showToast(error.message);}
  }));
  document.querySelectorAll('[data-reject-user]').forEach(button=>button.addEventListener('click',async()=>{
    if(!confirm('Recusar e excluir este cadastro?'))return;
    button.disabled=true;
    try{
      const response=await fetch(`/api/admin/users/${encodeURIComponent(button.dataset.rejectUser)}`,{method:'DELETE'});const result=await apiResult(response);
      if(!response.ok)throw new Error(result.error||'Não foi possível recusar o cadastro.');
      adminUsers=adminUsers.filter(user=>user.id!==button.dataset.rejectUser);render();showToast('Cadastro recusado.');
    }catch(error){button.disabled=false;showToast(error.message);}
  }));
  document.querySelectorAll('[data-approve-user]').forEach(button=>button.addEventListener('click',async()=>{
    button.disabled=true;
    try{
      const response=await fetch(`/api/admin/users/${encodeURIComponent(button.dataset.approveUser)}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({role:'member'})});
      const user=await response.json();if(!response.ok)throw new Error(user.error||'Não foi possível aprovar o cadastro.');
      adminUsers=adminUsers.map(item=>item.id===user.id?user:item);render();showToast(`${user.name} agora tem acesso como membro.`);
    }catch(error){button.disabled=false;showToast(error.message);}
  }));
  document.querySelectorAll('[data-request-status]').forEach(select=>select.addEventListener('change',async()=>{
    const previous=adjustmentRequests.find(item=>item.id===select.dataset.requestStatus)?.status;
    select.disabled=true;
    try{
      const response=await fetch(`/api/admin/requests/${encodeURIComponent(select.dataset.requestStatus)}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:select.value})});
      const item=await response.json();if(!response.ok)throw new Error(item.error||'Não foi possível atualizar a solicitação.');
      adjustmentRequests=adjustmentRequests.map(entry=>entry.id===item.id?item:entry);render();
    }catch(error){select.value=previous;select.disabled=false;showToast(error.message);}
  }));
  document.querySelectorAll('[data-request-song]').forEach(button=>button.addEventListener('click',()=>{
    const song=songs.find(item=>item.id===button.dataset.requestSong);
    if(!song)return;
    selectedId=song.id;activeServiceId=null;currentPage='edit';targetKey='';render();openEditor(song);
  }));
  document.querySelector('#request-history-toggle')?.addEventListener('click',()=>{requestsHistoryOpen=!requestsHistoryOpen;render();});
  document.querySelectorAll('[data-request-action]').forEach(button=>button.addEventListener('click',async()=>{
    const response=await fetch(`/api/admin/requests/${encodeURIComponent(button.dataset.requestId)}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:button.dataset.requestAction})});
    const item=await apiResult(response);if(!response.ok)return showToast(item.error||'Não foi possível atualizar a solicitação.');
    adjustmentRequests=adjustmentRequests.map(entry=>entry.id===item.id?item:entry);render();showToast(item.status==='done'?'Solicitação concluída e enviada ao histórico.':'Solicitação rejeitada e enviada ao histórico.');
  }));
  document.querySelector('#request-adjustment')?.addEventListener('click',()=>document.querySelector('#request-dialog')?.showModal());
  for(const id of ['request-close','request-cancel'])document.querySelector(`#${id}`)?.addEventListener('click',()=>document.querySelector('#request-dialog')?.close());
  document.querySelector('#request-form')?.addEventListener('submit',submitAdjustmentRequest);
  document.querySelector('#practice-toggle')?.addEventListener('click',async()=>{
    const song=currentSong(),add=!practiceItems.some(item=>item.songId===song?.id);if(!song)return;
    try{await setPractice(song.id,add);render();showToast(add?'Música adicionada à Prática.':'Música removida da Prática.');}catch(error){showToast(error.message);}
  });
  document.querySelectorAll('[data-practice-remove]').forEach(button=>button.addEventListener('click',async()=>{try{await setPractice(button.dataset.practiceRemove,false);render();}catch(error){showToast(error.message);}}));
  bindHoldReorder(document.querySelector('#practice-list'),'[data-practice-song]','practiceSong',async ids=>{await savePracticeOrder(ids);render();showToast('Ordem da Prática atualizada.');});
  document.querySelector('#new-meeting')?.addEventListener('click',()=>{editingServiceId=null;editingServiceType='meeting';render();document.querySelector('#service-dialog')?.showModal();});
  document.querySelector('#new-service')?.addEventListener('click',()=>{editingServiceId=null;editingServiceType='cult';render();document.querySelector('#service-dialog')?.showModal();});
  document.querySelector('#new-rehearsal')?.addEventListener('click',()=>{editingServiceId=null;editingServiceType='rehearsal';render();document.querySelector('#service-dialog')?.showModal();});
  document.querySelectorAll('[data-edit-service]').forEach(button=>button.addEventListener('click',()=>{editingServiceId=button.dataset.editService;editingServiceType=serviceEvents.find(item=>item.id===editingServiceId)?.type||'cult';render();document.querySelector('#service-dialog')?.showModal();}));
  document.querySelectorAll('[data-edit-service]').forEach(button=>{button.title='Editar evento';button.setAttribute('aria-label','Editar evento');});
  document.querySelectorAll('[data-delete-service]').forEach(button=>{button.title='Excluir evento';button.setAttribute('aria-label','Excluir evento');});
  document.querySelector('#service-date')?.addEventListener('change',event=>{const rehearsal=document.querySelector('#service-rehearsal');if(rehearsal&&!rehearsal.value)rehearsal.value=`${event.target.value}T16:30`;});
  document.querySelectorAll('[data-attendance]').forEach(button=>button.addEventListener('click',async event=>{event.stopPropagation();const response=await fetch(`/api/services/${encodeURIComponent(button.dataset.serviceId)}/attendance`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:button.dataset.attendance})});const result=await apiResult(response);if(!response.ok)return showToast(result.error);serviceEvents=serviceEvents.map(item=>item.id===result.id?result:item);render();}));
  document.querySelectorAll('[data-start-service]').forEach(button=>button.addEventListener('click',event=>{event.stopPropagation();const service=serviceEvents.find(item=>item.id===button.dataset.startService);const first=service?.songIds?.[0];if(!first)return;activeServiceId=service.id;servicePresentationMode=true;servicePresentationTransition='';selectedId=first;targetKey=serviceSongKey(service,songs.find(song=>song.id===first));render();}));
  document.querySelector('#service-history-toggle')?.addEventListener('click',()=>{
    servicesHistoryOpen=!servicesHistoryOpen;
    if(!servicesHistoryOpen&&serviceEvents.find(item=>item.id===openServiceId)?.archived)openServiceId=null;
    render();
  });
  document.querySelectorAll('[data-history-event]').forEach(button=>button.addEventListener('click',()=>{
    openServiceId=openServiceId===button.dataset.historyEvent?null:button.dataset.historyEvent;
    render();
  }));
  document.querySelectorAll('[data-service-event]').forEach(card=>{
    const toggle=()=>{openServiceId=openServiceId===card.dataset.serviceEvent?null:card.dataset.serviceEvent;render();};
    card.addEventListener('click',event=>{if(event.target.closest('button,input,select,textarea,label,a,[contenteditable]'))return;toggle();});
    card.addEventListener('keydown',event=>{if(event.target!==card||!['Enter',' '].includes(event.key))return;event.preventDefault();toggle();});
  });
  document.querySelectorAll('[data-service-tab]').forEach(button=>button.addEventListener('click',()=>{
    serviceDetailTabs.set(button.dataset.serviceId,button.dataset.serviceTab);openServiceId=button.dataset.serviceId;render();
  }));
  document.querySelectorAll('[data-service-assignment]').forEach(button=>button.addEventListener('click',async()=>{
    if(!currentUser){showToast('Entre com sua conta pessoal para participar da escala.');return;}
    button.disabled=true;
    try{
      const response=await fetch(`/api/services/${encodeURIComponent(button.dataset.serviceId)}/assignment`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({slot:button.dataset.serviceAssignment})});
      const result=await apiResult(response,'A escala ainda não está disponível no servidor. Feche e abra novamente o aplicativo.');if(!response.ok)throw new Error(result.error||'Não foi possível atualizar a escala.');
      serviceEvents=serviceEvents.map(item=>item.id===result.id?result:item);openServiceId=result.id;serviceDetailTabs.set(result.id,'team');render();showToast('Escala do culto atualizada.');
    }catch(error){button.disabled=false;showToast(error.message);}
  }));
  document.querySelectorAll('[data-service-chat-form]').forEach(form=>form.addEventListener('submit',async event=>{
    event.preventDefault();const textarea=form.querySelector('textarea'),text=textarea?.value.trim();if(!text||form.dataset.sending==='true')return;
    form.dataset.sending='true';
    const submit=form.querySelector('button[type="submit"]');if(submit)submit.disabled=true;
    try{
      const response=await fetch(`${form.dataset.serviceChatType==='meeting'?'/api/meetings/':'/api/services/'}${encodeURIComponent(form.dataset.serviceChatForm)}/messages`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})});
      const result=await apiResult(response,'O chat ainda não está disponível no servidor. Feche e abra novamente o aplicativo.');if(!response.ok)throw new Error(result.error);
      serviceEvents=serviceEvents.map(item=>String(item.id)===String(result.id)?result:item);openServiceId=String(result.id);serviceDetailTabs.set(String(result.id),'chat');render();
      requestAnimationFrame(()=>document.querySelector('.service-chat-messages')?.scrollTo({top:999999,behavior:'smooth'}));
    }catch(error){showToast(error.message);}finally{delete form.dataset.sending;if(submit)submit.disabled=false;}
  }));
  document.querySelectorAll('[data-service-chat-form] textarea').forEach(textarea=>textarea.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){
      event.preventDefault();
      if(!event.repeat&&textarea.form.dataset.sending!=='true')textarea.form.requestSubmit();
    }
  }));
  document.querySelectorAll('[data-refresh-service-chat]').forEach(button=>button.addEventListener('click',async()=>{
    button.disabled=true;try{await refreshServiceEvents();showToast('Conversa atualizada.');}catch(error){button.disabled=false;showToast(error.message);}
  }));
  for(const id of ['service-close','service-cancel'])document.querySelector(`#${id}`)?.addEventListener('click',()=>{editingServiceId=null;document.querySelector('#service-dialog')?.close();});
  document.querySelector('#service-form')?.addEventListener('submit',saveServiceEvent);
  document.querySelectorAll('[name="service-song"]').forEach(input=>input.addEventListener('change',()=>{
    const option=input.closest('[data-service-option]'),selects=option?.querySelectorAll('[data-service-key],[data-service-category]')||[];
    option?.classList.toggle('selected',input.checked);
    selects.forEach(select=>select.disabled=!input.checked);
  }));
  document.querySelector('#service-song-search')?.addEventListener('input',event=>{const needle=normalizedSongTitle(event.target.value);document.querySelectorAll('[data-service-option]').forEach(option=>option.hidden=!option.dataset.title.includes(needle));});
  document.querySelectorAll('[data-delete-service]').forEach(button=>button.addEventListener('click',async()=>{if(!confirm('Excluir esta programação de culto?'))return;const response=await fetch(`/api/services/${encodeURIComponent(button.dataset.deleteService)}`,{method:'DELETE'});if(response.ok){serviceEvents=serviceEvents.filter(item=>item.id!==button.dataset.deleteService);render();}else showToast('Não foi possível excluir o culto.');}));
  document.querySelectorAll('[data-service-event]').forEach(card=>{
    const eventId=card.dataset.serviceEvent;
    const service=serviceEvents.find(item=>item.id===eventId);if(!canManageEventSongs(service))return;
    bindHoldReorder(card.querySelector('ol'),'[data-service-sort-song]','serviceSortSong',async ids=>{
      if(!service)return;
      const songKeys=Object.fromEntries(ids.map(id=>{const song=songs.find(item=>item.id===id);return [id,serviceSongKey(service,song)];}));
      const songCategories=Object.fromEntries(ids.map(id=>[id,service.songCategories?.[id]||'cult']));
      const response=await fetch(`/api/services/${encodeURIComponent(eventId)}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({songIds:ids,songKeys,songCategories})});
      const result=await response.json();if(!response.ok)throw new Error(result.error||'Não foi possível alterar a ordem.');
      serviceEvents=serviceEvents.map(item=>item.id===result.id?result:item);render();showToast('Ordem do culto atualizada.');
    });
  });
}

document.addEventListener('keydown', async event => {
  if(servicePresentationMode&&['Escape','ArrowLeft','ArrowRight'].includes(event.key)){
    event.preventDefault();
    if(event.key==='Escape')closeServicePresentation();
    else moveWithinActiveService(event.key==='ArrowRight'?1:-1);
    return;
  }
  if (!canEditSongs() || currentPage !== 'edit' || !currentSong() || event.defaultPrevented || event.isComposing) return;
  if (document.querySelector('dialog[open]') || event.target.closest('input,textarea,select,[contenteditable],.chord-entry-popover')) return;
  if (isUndo(event)) {
    event.preventDefault();
    if (savingEdit || event.repeat) return;
    const old = savedHistory.get(selectedId)?.pop();
    if (old) await saveExisting(old,true,false);
    return;
  }
  const button = event.target.closest('[data-chord-index]');
  if (!button || !['Delete','Backspace'].includes(event.key)) return;
  event.preventDefault();
  if (savingEdit || event.repeat) return;
  const song = structuredClone(currentSong());
  song.chords.splice(Number(button.dataset.chordIndex),1);
  await saveExisting(song);
});

function openEditor(song, focusLine, { importedDraft = false } = {}) {
  if (!canEditSongs()) { showToast('Ação disponível para administradores e editores de música.'); return; }
  editorSong = song ? structuredClone(song) : { id: crypto.randomUUID(), title: '', text: '', chords: [], originalKey: 'C', version: 0 };
  document.querySelector('#editor-heading').textContent = importedDraft ? 'Revisar música importada' : song ? 'Editar música' : 'Nova música';
  document.querySelector('#editor-fields').innerHTML = `
    <label class="form-label">Título<input id="edit-title" required maxlength="120" value="${esc(editorSong.title)}" placeholder="Ex.: Nome da música" /></label>
    <label class="review-toggle"><input id="edit-review" type="checkbox" ${editorSong.needsReview ? 'checked' : ''} /><span><strong>Marcar para revisar</strong><small>Mostra um aviso colorido nesta música na página Editar.</small></span></label>
    ${isAdmin?`<label class="audio-upload-field"><span><strong>Áudio de referência</strong><small>${editorSong.audio?.name ? `Atual: ${esc(editorSong.audio.name)} · escolha outro arquivo para substituir.` : 'Anexe uma gravação de como a música deve ser tocada ou cantada.'}</small></span><input id="edit-audio" type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.webm" /></label>`:'<p class="editor-review-note">Editores enviam alterações para revisão administrativa. Áudios são adicionados somente por administradores.</p>'}
    <label class="form-label">Tom original<select id="edit-key">${keys.map((key) => `<option ${key===editorSong.originalKey?'selected':''}>${key}</option>`).join('')}</select></label>
    <label class="form-label bpm-field">BPM<input id="edit-bpm" type="number" min="30" max="300" step="1" value="${editorSong.bpm || ''}" placeholder="Ex.: 72" /></label>
    <label class="form-label song-notes-field">Comentários e orientações<textarea id="edit-notes" rows="4" maxlength="10000" placeholder="Ex.: Introdução duas vezes; piano inicia sozinho; repetir o coro no final…">${esc(editorSong.notes||'')}</textarea><small>Orientações de arranjo, introdução, dinâmica e execução.</small></label>\n    <section class="editor-youtube-fields"><label class="review-toggle"><input id="edit-youtube-enabled" type="checkbox" ${editorSong.youtubeUrl?'checked':''} /><span><strong>Adicionar mídia do YouTube</strong><small>O link só será exibido na música se esta opção estiver marcada.</small></span></label><input id="edit-youtube" class="text-input" type="url" value="${esc(editorSong.youtubeUrl||'')}" placeholder="Cole o link do vídeo do YouTube" /><p id="edit-youtube-status" class="form-feedback" aria-live="polite"></p><div id="edit-youtube-preview" class="youtube-preview"></div></section>
    <section class="auto-fix-panel"><div><strong>Ajustes automáticos</strong><small>Corrige nomes de acordes, remove linhas sem conteúdo e copia cifras entre frases iguais.</small></div><button class="secondary-button" id="auto-fix-song" type="button">Analisar e corrigir</button></section>
    <div id="phrase-workspace"></div>`;
  document.querySelector("#edit-dialog").showModal();
  document.querySelector('#save-song').disabled = false;
  document.querySelector('#edit-title').addEventListener('input',event=>{const start=event.target.selectionStart;event.target.value=event.target.value.toLocaleUpperCase('pt-BR');event.target.setSelectionRange(start,start);});
  const syncYoutubePreview=()=>{const enabled=document.querySelector('#edit-youtube-enabled')?.checked,url=document.querySelector('#edit-youtube')?.value.trim()||'',status=document.querySelector('#edit-youtube-status'),preview=document.querySelector('#edit-youtube-preview');if(status)status.textContent=enabled?(youtubeEmbedUrl(url)?'Vídeo detectado e pronto para visualizar.':'Cole um link válido do YouTube.'):'A mídia não será adicionada.';if(preview)preview.innerHTML=enabled&&youtubeEmbedUrl(url)?'<iframe src="'+esc(youtubeEmbedUrl(url))+'" title="Pré-visualização do clipe" loading="lazy" allowfullscreen></iframe>':'';};
  document.querySelector('#edit-youtube')?.addEventListener('input',syncYoutubePreview);
  document.querySelector('#edit-youtube-enabled')?.addEventListener('change',syncYoutubePreview);
  syncYoutubePreview();
  const readScore = editPhrases(document.querySelector("#phrase-workspace"),editorSong,focusLine,esc,measureTextPx);
  document.querySelector('#auto-fix-song').onclick=()=>{
    const snapshot={...editorSong,title:document.querySelector('#edit-title').value.trim(),bpm:Number(document.querySelector('#edit-bpm').value)||0,...readScore()};
    const fixed=automaticSongFixes(snapshot);
    const {normalizedChords,removedLines,copiedLines}=fixed.report;
    if(!normalizedChords&&!removedLines&&!copiedLines){showToast('Nenhum ajuste automático foi necessário.');return;}
    document.querySelector('#edit-dialog').close();
    openEditor(fixed.song,focusLine,{importedDraft});
    showToast(`Ajustes: ${normalizedChords} acorde(s) corrigido(s), ${removedLines} linha(s) removida(s), ${copiedLines} frase(s) cifrada(s). Revise antes de salvar.`);
  };
  let submitted = false;
  document.querySelector('#edit-form').onsubmit = async (event) => {
    if (event.submitter?.id !== 'save-song') return;
    event.preventDefault();
    if (submitted) return;
    const audioFile = isAdmin ? document.querySelector('#edit-audio')?.files?.[0] : null;
    if (audioFile && !navigator.onLine) { showToast('Conecte o aplicativo para anexar o áudio.'); return; }
    editorSong.title = document.querySelector('#edit-title').value.trim().toLocaleUpperCase('pt-BR');
    editorSong.needsReview = document.querySelector('#edit-review').checked;
    editorSong.bpm = Math.max(0,Math.min(300,Number(document.querySelector('#edit-bpm').value)||0));
    editorSong.notes = document.querySelector('#edit-notes').value.trim();
    const youtubeEnabled=document.querySelector('#edit-youtube-enabled')?.checked, youtubeInput=document.querySelector('#edit-youtube')?.value.trim()||'';
    if(youtubeEnabled&&!youtubeEmbedUrl(youtubeInput)){showToast('Cole um link válido do YouTube ou desmarque a opção.');return;}
    editorSong.youtubeUrl=youtubeEnabled?youtubeInput:'';
    Object.assign(editorSong,readScore());
    editorSong.originalKey = originalKeyFromFirstPhrase(editorSong,document.querySelector('#edit-key').value);
    if (!editorSong.title) { showToast('Informe o título da música.'); return; }
    submitted = true;
    event.submitter.disabled = true;
    if (!song || importedDraft) {
      const created = { ...editorSong, id: editorSong.id || crypto.randomUUID(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), version: 0 };
      songs.unshift(created); selectedId = created.id; queueSong(created, 'create');
      if (navigator.onLine) await syncPending(false);
    } else {
      await saveExisting(editorSong, false);
    }
    if (audioFile) {
      try { await uploadSongAudio(editorSong.id,audioFile); }
      catch (error) { showToast(error.message); }
    }
    targetKey = editorSong.originalKey;
    document.querySelector('#edit-dialog').close();
    if (importedDraft && isAdmin) importNotice = `“${editorSong.title}” foi adicionada à biblioteca.`;
    render();
  };
}

async function uploadSongAudio(songId,file) {
  const direct = await directUpload(file,'audio');
  let request;
  if (direct) request = {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(direct)};
  else { const form = new FormData(); form.append('audio',file,file.name); request = {method:'POST',body:form}; }
  const response = await fetch(`/api/songs/${encodeURIComponent(songId)}/audio`,request);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'A música foi salva, mas não foi possível anexar o áudio.');
  songs = songs.map(song => song.id === payload.id ? payload : song);
  await cachePut(payload);
  editorSong = payload;
  return payload;
}

async function saveExisting(song, redraw = true, record = true) {
  if (!canEditSongs()) { showToast('Ação disponível para administradores e editores de música.'); return; }
  song.originalKey = originalKeyFromFirstPhrase(song,song.originalKey || 'C');
  const previous = songs.find((item) => item.id === song.id);
  if (record && previous) {
    const history = savedHistory.get(song.id) || [];
    history.push(structuredClone(previous));
    if (history.length > 80) history.shift();
    savedHistory.set(song.id,history);
  }
  savingEdit = true;
  try {
    const updated = { ...song, updatedAt: new Date().toISOString(), version: previous?.version || song.version || 1 };
    songs = songs.map((item) => item.id === updated.id ? updated : item);
    queueSong(updated, 'update', updated.version);
    await cachePut(updated);
    if (navigator.onLine) {
      await syncPending(redraw);
      const auditResponse=await fetch('/api/admin/audit').catch(()=>null);
      if(auditResponse?.ok)auditEntries=await auditResponse.json();
    }
    else if (redraw) render();
  } finally { savingEdit = false; }
}

async function deleteCurrentSong() {
  const song = currentSong();
  if (song && confirm(`Remover “${song.title}” desta biblioteca?`)) await deleteSong(song);
}

async function deleteSong(song) {
  if (!isAdmin) { showToast('Somente administradores podem excluir músicas.'); return; }
  songs = songs.filter((item) => item.id !== song.id);
  pendingSync = pendingSync.filter((item) => item.song.id !== song.id);
  if (song.version) pendingSync.push({ song, operation: 'delete', expectedVersion: song.version });
  await metaPut('pending', pendingSync);
  await cacheDelete(song.id);
  if (navigator.onLine && song.version) await syncPending(false);
  selectedId = null;
  render();
}

async function importFiles(fileList) {
  if (!canEditSongs()) { showToast('Ação disponível para administradores e editores de música.'); return; }
  const files = [...(fileList || [])].filter((file) => /\.(docx|pdf|pptx|ppt)$/i.test(file.name));
  document.querySelector('#file-input').value = '';
  document.querySelector('#folder-input').value = '';
  if (!files.length) { showToast('Selecione arquivos Word, PDF ou PowerPoint.'); return; }
  if (!navigator.onLine) { showToast('Para importar arquivos, conecte este dispositivo ao app.'); return; }
  const priority = { docx: 0, pptx: 1, ppt: 2, pdf: 3 };
  files.sort((left, right) => {
    const leftBase = left.name.split(/[\\/]/).pop();
    const rightBase = right.name.split(/[\\/]/).pop();
    const leftTitle = normalizeTitle(leftBase.replace(/\.[^.]+$/, '').replace(/^\d+[.\s_-]*/, ''));
    const rightTitle = normalizeTitle(rightBase.replace(/\.[^.]+$/, '').replace(/^\d+[.\s_-]*/, ''));
    return leftTitle.localeCompare(rightTitle, 'pt-BR') || priority[leftBase.split('.').pop().toLowerCase()] - priority[rightBase.split('.').pop().toLowerCase()];
  });
  let added = 0; let failures = [];
  importNotice = `Lendo ${files.length} arquivo(s)…`;
  render();
  for (let offset = 0; offset < files.length; offset += 12) {
    const batch = files.slice(offset, offset + 12);
    try {
      let response;
      if (await serverStorageMode() === 'blob') {
        const uploaded = [];
        for (const file of batch) { const direct = await directUpload(file,'import'); uploaded.push({ url: direct.blobUrl, name: file.webkitRelativePath || file.name }); }
        response = await fetch('/api/import/blobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files: uploaded }) });
      } else {
        const form = new FormData();
        batch.forEach((file) => form.append('files', file, file.webkitRelativePath || file.name));
        response = await fetch('/api/import', { method: 'POST', body: form });
      }
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Não foi possível importar este lote.');
      for (const result of payload.results || []) {
        if (result.error) {
          failures.push(`${result.name}: ${result.error}`);
          const shortName = result.name.split(/[\\/]/).pop();
          const title = shortName.replace(/\.[^.]+$/, '').replace(/^\d+[.\s_-]*/, '').trim() || 'Música para revisar';
          const placeholder = { id: crypto.randomUUID(), title, text: '', chords: [], originalKey: 'C', sourceName: shortName, sourceType: shortName.split('.').pop().toLowerCase(), relativePath: result.name, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), version: 0 };
          songs.unshift(placeholder); selectedId = placeholder.id; queueSong(placeholder, 'create'); added++;
          continue;
        }
        const parsed = parseScore(result.text);
        const title = parsed.text.split('\n').find(line => line.trim())?.trim() || result.title;
        const song = {
          id: crypto.randomUUID(), title, ...parsed,
          originalKey: originalKeyFromFirstPhrase(parsed,'C'),
          sourceName: result.sourceName, sourceType: result.sourceType, relativePath: result.relativePath,
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), version: 0,
        };
        songs.unshift(song); selectedId = song.id; targetKey = song.originalKey;
        queueSong(song,'create'); added++;
      }
      importNotice = `Lidos ${Math.min(offset+batch.length,files.length)} de ${files.length} arquivo(s)…`;
      render();
    } catch (error) { failures.push(`Falha na importação: ${error.message}`); }
  }
  await metaPut('pending', pendingSync);
  if (pendingSync.length) await syncPending();
  const summary = `${added} música(s) importada(s)${failures.length ? `, ${failures.length} arquivo(s) precisam de revisão` : ''}.`;
  importNotice = summary;
  render();
  if (failures.length) showToast(`${summary} Primeiro problema: ${failures[0]}`); else showToast(summary);
}

function normalizeTitle(title) { return title.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(); }

function updateImportAudioMatches(value="",open=true){
  const input=document.querySelector("#import-audio-search"),results=document.querySelector("#import-audio-results"),hidden=document.querySelector("#import-audio-song");
  if(!input||!results)return;
  const needle=normalizeTitle(value),matches=sortedSongs(songs).filter(song=>!needle||normalizeTitle(String(song.title||"")+" "+String(song.text||"")).includes(needle));
  results.replaceChildren(...matches.slice(0,30).map(song=>{const button=document.createElement("button");button.type="button";button.className="audio-result-item";button.dataset.importAudioSong=song.id;button.textContent=song.title;return button;}));
  results.hidden=!open||!needle||!matches.length;
  if(hidden&&!matches.some(song=>song.id===hidden.value)){hidden.value="";delete input.dataset.selectedSongTitle;input.classList.remove("has-selection");}
  const feedback=document.querySelector("#import-audio-feedback");if(feedback)feedback.textContent=needle?(matches.length+" música(s) encontrada(s)."):"";
  results.querySelectorAll("[data-import-audio-song]").forEach(button=>button.addEventListener("click",()=>{
    hidden.value=button.dataset.importAudioSong;
    input.value=button.textContent;
    input.dataset.selectedSongTitle=button.textContent;
    input.classList.add("has-selection");
    results.hidden=true;
    syncImportAudioState();
  }));
  syncImportAudioState();
}
function syncImportAudioState(){
  const file=document.querySelector("#import-audio-file")?.files?.[0],song=document.querySelector("#import-audio-song")?.value,button=document.querySelector("#import-audio-attach");
  if(button)button.disabled=!(file&&song);
}
function attachImportedAudio(){
  if(!isAdmin){showToast("Somente administradores podem adicionar áudios diretamente.");return;}
  const file=document.querySelector("#import-audio-file")?.files?.[0],songId=document.querySelector("#import-audio-song")?.value,button=document.querySelector("#import-audio-attach");
  if(!file||!songId){showToast("Escolha um áudio e selecione a música.");return;}
  if(button)button.disabled=true;
  uploadSongAudio(songId,file).then(()=>{showToast("Áudio vinculado à música.");render();}).catch(error=>showToast(error.message||"Não foi possível vincular o áudio.")).finally(syncImportAudioState);
}

async function importFromUrl(pasted) {
  if (!canEditSongs()) { showToast('Ação disponível para administradores e editores de música.'); return; }
  const field = document.querySelector('#import-url') || document.querySelector('#song-url');
  const url = field?.value.trim();
  if (!pasted && !url) { showToast('Cole um link do Cifra Club.'); field?.focus(); return; }
  const button = document.querySelector(pasted ? '#import-paste' : '#import-url-submit') || document.querySelector('#import-url');
  const feedback = document.querySelector('#url-feedback') || document.querySelector('#import-results');
  if(button)button.disabled = true;
  try {
    let payload;
    if (pasted) {
      const text = document.querySelector('#paste-text').value;
      if (!text.trim()) throw new Error('Cole o trecho da música com a letra e as cifras.');
      payload = {text,title:document.querySelector('#paste-title').value.trim()};
    } else {
      if(feedback){feedback.hidden = false; feedback.classList.remove('error');
      feedback.textContent = 'Lendo a cifra…';}
      const response = await fetch('/api/import/url', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url})});
      if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('O servidor do app não respondeu à importação. Abra o app pelo atalho e tente novamente.');
      payload = await response.json();
      if (response.status === 403) {
        isAdmin = false;
        currentPage = 'import';
        render();
        showToast('Sua sessão de administrador expirou. Entre novamente e tente importar.');
        document.querySelector('#auth-dialog')?.showModal();
        return;
      }
      if (!response.ok) throw new Error(payload.error || 'Não foi possível acessar a cifra.');
    }
    const parsed = parseCifraClubScore(payload.text, payload.marks);
    if (!parsed.text.trim() && !parsed.chords.length) throw new Error('Nenhuma frase ou cifra foi encontrada.');
    const imported = {
      id: crypto.randomUUID(), title: payload.title || parsed.text.split('\n').find(line => line.trim()) || 'Música',
      ...parsed,
      sourceTone: payload.sourceTone || '',
      originalKey: originalKeyFromFirstPhrase(parsed,'C'),
      sourceName: payload.sourceName || 'Cifra Club', sourceType: 'cifraclub', relativePath: payload.relativePath || url, youtubeUrl: payload.youtubeUrl || '',
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), version: 0,
    };
    if(feedback){feedback.hidden = false;
    feedback.textContent = 'Revise a letra e as cifras. A música só será adicionada à biblioteca ao clicar em Salvar música. Cancelar descarta esta revisão.';}
    openEditor(imported, undefined, { importedDraft: true });
  } catch (error) {
    if(feedback){feedback.hidden = false; feedback.classList.add('error');
    feedback.textContent = (error instanceof TypeError ? 'Não foi possível conectar ao servidor do app.' : error.message) + (pasted ? '' : ' Você também pode copiar a cifra no site e colá-la abaixo.');}
    document.querySelector('#paste-score')?.setAttribute('open','');
  } finally {
    if(button)button.disabled = false;
  }
}

function openChord(originalSymbol, chordIndex, editable = false) {
  const dialog = document.querySelector('#chord-dialog');
  if (dialog.open) dialog.close();
  const song = structuredClone(currentSong());
  const shift = song ? intervalBetween(targetKey || song.originalKey, song.originalKey) : 0;
  const flats = ['F','Eb','Ab','Bb','Db'].includes(targetKey);
  const symbol = transposeChord(originalSymbol, shift, flats);
  const notes = chordNotes(symbol);
  const instrument = selectedInstrument === 'teclado' ? 'teclado' : 'violao';
  const definition = chordDefinition(symbol,instrument);
  const content = instrument === 'teclado'
    ? `<section class="chord-instrument-view"><h3>Piano / teclado</h3>${renderKeyboard(notes,definition)}</section>`
    : `<section class="chord-instrument-view"><h3>Violão / guitarra</h3><div class="dictionary-guitar-editor">${renderGuitarEditor(definition,false)}</div></section>`;
  const guitarRecorded=instrument==='violao';
  const playLabel = `▶ Tocar acorde · ${instrumentName(instrument)}`;
  const recordedLabel = '▶ Tocar acorde · violão de aço';
  const audioButtons=guitarRecorded
    ? `<button type="button" class="play-chord-button recorded-audio-button" id="play-recorded-chord">${esc(recordedLabel)}</button>`
    : `<button type="button" class="play-chord-button" id="play-chord" data-audio-instrument="${instrument}">${esc(playLabel)}</button>`;
  document.querySelector('#chord-detail').innerHTML = `<div class="dialog-head"><div><p class="eyebrow">DICIONÁRIO · ${esc(instrumentName(instrument).toUpperCase())}</p><h2>${esc(symbol)}</h2></div><button class="icon-button close-dialog" id="chord-x" aria-label="Fechar">×</button></div><div class="audio-compare-buttons">${audioButtons}</div>${editable && canEditSongs() ? `<div class="chord-edit-panel"><label class="form-label">Cifra neste ponto<input id="chord-symbol-edit" value="${esc(symbol)}" maxlength="16" autocomplete="off" /></label><div class="chord-edit-actions"><button class="secondary-button" id="add-chord-here" type="button">Adicionar outra aqui</button><button class="primary-button" id="save-current-chord" type="button">Salvar alteração</button></div><small>O acorde será salvo na cifra original e continuará acompanhando a transposição.</small></div>` : ''}<div class="chord-detail-body">${content}<div class="chord-notes"><strong>Notas:</strong> ${notes.map(esc).join(' · ') || 'não identificadas'}</div></div>`;
  dialog.showModal();
  document.querySelector('#chord-x').addEventListener('click', () => document.querySelector('#chord-dialog').close());
  document.querySelector('#play-chord')?.addEventListener('click', () => {
    const audioInstrument = document.querySelector('#play-chord').dataset.audioInstrument === 'teclado' ? 'teclado' : 'violao';
    playChord(notes,audioInstrument,definition);
    const button = document.querySelector('#play-chord');
    button.textContent = '♪ Tocando…';
    setTimeout(() => { if (button.isConnected) button.textContent = playLabel; }, 1300);
  });
  document.querySelector('#play-recorded-chord')?.addEventListener('click', async () => {
    const button=document.querySelector('#play-recorded-chord');button.disabled=true;
    try{await playRecordedChord(symbol,instrument);button.textContent='♪ Tocando…';setTimeout(()=>{if(button.isConnected){button.textContent=recordedLabel;button.disabled=false;}},1700);}
    catch(error){button.disabled=false;showToast(error.message);}
  });
  if (!editable || !canEditSongs()) return;
  const save = async (addAnother) => {
    const entered = normalizeChordSymbol(document.querySelector('#chord-symbol-edit').value);
    const parsed = chordParts(entered);
    if (!song || !entered || !parsed || parsed.rootIndex < 0) { showToast('Digite uma cifra válida, como Dm ou G/B.'); return; }
    const original = transposeChord(entered, -shift, ['F','Eb','Ab','Bb','Db'].includes(song.originalKey));
    const currentChord = song.chords[chordIndex];
    if (!currentChord) return;
    if (addAnother) {
      const candidate={...currentChord,symbol:original};
      if(sameChordAt(song.chords,candidate)){
        alert(`A cifra ${entered} já existe neste ponto da frase.`);
        return;
      }
      song.chords=[...song.chords,candidate];
    }
    else song.chords[chordIndex] = { ...currentChord, symbol: original };
    document.querySelector('#chord-dialog').close();
    await saveExisting(song);
  };
  document.querySelector('#save-current-chord').addEventListener('click', () => save(false));
  document.querySelector('#add-chord-here').addEventListener('click', () => save(true));
}

function renderKeyboard(notes, customDefinition) {
  const pitch = note => rootIndex(String(note).replace('♭','b').replace('♯','#'));
  const defaultKeys=notes.map(pitch).filter(value=>value>=0);
  const state=customDefinition?.keys?.length
    ? customDefinition
    : {keys:defaultKeys,keyFingers:Array.from({length:24},(_,position)=>defaultKeys.includes(position)?1:0)};
  return renderPianoKeyboard(state,false);
}

function renderCustomGuitar(definition, parts) {
  const frets = definition.frets.map(value => Number(value));
  const left = 18, top = 22, width = 174, neckWidth = width - 36, neckHeight = 120, gap = neckWidth / 5, fretHeight = neckHeight / 6, markerY = 168;
  const lines = Array.from({length:7}, (_,i) => `<line x1="${left}" y1="${top+i*fretHeight}" x2="${left+neckWidth}" y2="${top+i*fretHeight}" class="${i===0?'diagram-nut-line':'diagram-fret-line'}"/>`).join('');
  const barres = barreGroups(definition);
  const barred = new Set(barres.flatMap(group => group.strings.map(string => `${group.fret}:${string}`)));
  const strings = frets.map((fret,index) => { const x=left+index*gap; const status=stringMarker(definition,index); const marker=status==='mute'?`<text x="${x}" y="${markerY}" class="diagram-mute-svg">×</text>`:`<circle cx="${x}" cy="${markerY}" r="${status==='root'?5:4}" class="${status==='root'?'diagram-root-svg':'diagram-open-svg'}"/>`; const finger=fret>0&&!barred.has(`${fret}:${index}`)?`<circle cx="${x}" cy="${top+(fret-.5)*fretHeight}" r="8" class="diagram-finger-svg"/><text x="${x}" y="${top+(fret-.5)*fretHeight+3}" class="diagram-finger-number">${fingerNumber(definition,index)}</text>`:''; return `<line x1="${x}" y1="${top}" x2="${x}" y2="${top+neckHeight}" class="diagram-string-svg"/>${finger}${marker}`; }).join('');
  const barreShapes = barres.map(group => { const x=left+group.first*gap-7, y=top+(group.fret-.5)*fretHeight-4, shapeWidth=(group.last-group.first)*gap+14; return `<rect x="${x}" y="${y}" width="${shapeWidth}" height="8" rx="4" class="diagram-finger-svg"/>`; }).join('');
  return `<div class="fretboard diagram-card"><div class="fret-label">Diagrama personalizado</div><svg class="chord-diagram" viewBox="0 0 174 195" role="img" aria-label="Diagrama personalizado de ${esc(parts.root || '')}"><rect x="${left}" y="${top}" width="${neckWidth}" height="${neckHeight}" class="diagram-neck-svg"/>${lines}${strings}${barreShapes}</svg></div><p class="dictionary-caption">Desenho personalizado pelo administrador.</p>`;
}

function renderStringShape(parts, instrument, symbol = '') {
  const custom = chordDefinitions[symbol]?.violao;
  if (custom?.frets?.length === 6) return renderCustomGuitar(custom, parts);
  if (!parts) {
    return `<div class="shape-unavailable">Ainda não há um desenho cadastrado para esse tipo de acorde. Use as notas indicadas abaixo para montar outra posição.</div>`;
  }
  const shapeIntervals = [...parts.intervals];
  if (/^(?:maj|M|Δ)?9/.test(parts.suffix)) {
    const majorNinth = /^(?:maj|M|Δ)/.test(parts.suffix);
    if (!shapeIntervals.includes(majorNinth ? 11 : 10)) shapeIntervals.push(majorNinth ? 11 : 10);
    if (!shapeIntervals.includes(2)) shapeIntervals.push(2);
  }
  if (/^m9/i.test(parts.suffix)) {
    if (!shapeIntervals.includes(10)) shapeIntervals.push(10);
    if (!shapeIntervals.includes(2)) shapeIntervals.push(2);
  }
  const quality = shapeIntervals.join(',');
  const shapeType = ({ '0,4,7':'major', '0,3,7':'minor', '0,4,7,10':'7', '0,3,7,10':'m7', '0,4,7,11':'maj7', '0,4,7,10,2':'9', '0,3,7,10,2':'m9', '0,4,7,11,2':'maj9' })[quality];
  if (!shapeType) return `<div class="shape-unavailable">Ainda não há um desenho cadastrado para esse tipo de acorde. Use as notas indicadas abaixo para montar outra posição.</div>`;
  const isMinor = shapeType === 'minor' || shapeType === 'm7';
  const root = parts.rootIndex;
  let frets;
  let strings;
  let fingers;
  if (instrument === 'ukulele') {
    const shift = (root - 9 + 12) % 12;
    const ukeShapes = { major:[2,1,0,0], minor:[2,0,0,0], '7':[0,1,0,0], m7:[0,0,0,0], maj7:[1,1,0,0], '9':[0,1,0,2], m9:[0,0,0,2], maj9:[1,1,0,2] };
    frets = ukeShapes[shapeType].map((fret) => fret + shift);
    fingers = ukeShapes[shapeType].map((fret) => fret > 0 ? 1 : 0);
    strings = ['G','C','E','A'];
  } else {
    const eShift = (root - 4 + 12) % 12;
    const aShift = (root - 9 + 12) % 12;
    const eShapes = { major:[0,2,2,1,0,0], minor:[0,2,2,0,0,0], '7':[0,2,0,1,0,0], m7:[0,2,0,0,0,0], maj7:[0,2,1,1,0,0], '9':[0,2,0,1,0,2], m9:[0,2,0,0,0,2], maj9:[0,2,1,1,0,2] };
    const aShapes = { major:[-1,0,2,2,2,0], minor:[-1,0,2,2,1,0], '7':[-1,0,2,0,2,0], m7:[-1,0,2,0,1,0], maj7:[-1,0,2,1,2,0], '9':[-1,0,2,0,2,2], m9:[-1,0,2,0,1,2], maj9:[-1,0,2,1,2,2] };
    const noteName = ['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'][root];
    const openShapes = {
      C: { major:[-1,3,2,0,1,0], maj7:[-1,3,2,0,0,0], '7':[-1,3,2,3,1,0], '9':[-1,3,2,3,3,0], maj9:[-1,3,2,0,0,0] },
      D: { major:[-1,-1,0,2,3,2], minor:[-1,-1,0,2,3,1], '7':[-1,-1,0,2,1,2], maj7:[-1,-1,0,2,2,2] },
      E: { major:[0,2,2,1,0,0], minor:[0,2,2,0,0,0], '7':[0,2,0,1,0,0], m7:[0,2,0,0,0,0], maj7:[0,2,1,1,0,0], '9':[0,2,0,1,0,2], m9:[0,2,0,0,0,2] },
      G: { major:[3,2,0,0,0,3], '7':[3,2,0,0,0,1], maj7:[3,2,0,0,0,2] },
      A: { major:[-1,0,2,2,2,0], minor:[-1,0,2,2,1,0], '7':[-1,0,2,0,2,0], m7:[-1,0,2,0,1,0], maj7:[-1,0,2,1,2,0], '9':[-1,0,2,0,2,2], m9:[-1,0,2,0,1,2] },
    };
    const slashShapes = {
      'A/C#':[-1,4,2,2,2,0], 'A/E':[-1,0,2,2,2,0],
      'C/E':[0,3,2,0,1,0], 'C/G':[3,3,2,0,1,0],
      'D/F#':[2,0,0,2,3,2], 'D/A':[-1,0,0,2,3,2],
      'E/G#':[4,2,2,1,0,0], 'G/B':[-1,2,0,0,0,3],
    };
    const open = openShapes[noteName]?.[shapeType];
    const slash = parts.bass ? slashShapes[`${noteName}/${parts.bass}`] : null;
    const useAShape = eShift > aShift;
    frets = slash || open || (useAShape ? aShapes[shapeType].map((fret) => fret < 0 ? -1 : fret + aShift)
      : eShapes[shapeType].map((fret) => fret < 0 ? -1 : fret + eShift));
    strings = ['E','A','D','G','B','e'];
    const fingerTemplates = {
      major:[0,2,3,1,0,0], minor:[0,2,3,0,0,0], '7':[0,2,0,1,0,0], m7:[0,2,0,0,0,0], maj7:[0,2,1,1,0,0], '9':[0,2,0,1,0,3], m9:[0,2,0,0,0,3], maj9:[0,2,1,0,0,0]
    };
    const openFingerShapes = {
      C: { major:[0,3,2,0,1,0], maj7:[0,3,2,0,0,0], '7':[0,3,2,4,1,0], '9':[0,3,2,4,4,0], maj9:[0,3,2,0,0,0] },
      D: { major:[0,0,0,1,3,2], minor:[0,0,0,2,3,1], '7':[0,0,0,2,1,3], maj7:[0,0,0,1,2,3] },
      E: { major:[0,2,3,1,0,0], minor:[0,2,3,0,0,0], '7':[0,2,0,1,0,0], m7:[0,2,0,0,0,0], maj7:[0,2,1,1,0,0], '9':[0,2,0,1,0,3], m9:[0,2,0,0,0,3] },
      G: { major:[2,1,0,0,0,3], '7':[2,1,0,0,0,1], maj7:[2,1,0,0,0,3] },
      A: { major:[0,0,1,2,3,0], minor:[0,0,2,3,1,0], '7':[0,0,2,0,3,0], m7:[0,0,2,0,1,0], maj7:[0,0,2,1,3,0], '9':[0,0,2,0,3,4], m9:[0,0,2,0,1,3] },
    };
    const slashFingerShapes = { 'A/C#':[0,1,2,2,2,0], 'A/E':[0,0,1,2,3,0], 'C/E':[0,3,2,0,1,0], 'C/G':[3,4,2,0,1,0], 'D/F#':[1,0,0,2,3,2], 'D/A':[0,0,0,1,3,2], 'E/G#':[3,2,3,1,0,0], 'G/B':[0,1,0,0,0,2] };
    fingers = slash ? (slashFingerShapes[`${noteName}/${parts.bass}`] || frets.map(fret => fret > 0 ? 1 : 0)) : open ? (openFingerShapes[noteName]?.[shapeType] || frets.map(fret => fret > 0 ? 1 : 0)) : fingerTemplates[shapeType] || frets.map(fret => fret > 0 ? 1 : 0);
  }
  const firstFret = Math.max(1, Math.min(...frets.filter((fret) => fret > 0)) || 1);
  const useWindow = Math.max(0, firstFret - 1);
  const visibleFrets = frets.map((fret) => fret < 0 ? -1 : fret - useWindow);
  const tuning = instrument === 'ukulele' ? [7,0,4,9] : [4,9,2,7,11,4];
  const rootMarkers = visibleFrets.map((fret,index) => frets[index] >= 0 && (tuning[index] + frets[index]) % 12 === root);
  const width = instrument === 'ukulele' ? 124 : 174;
  const left = 18, top = 22, neckWidth = width - 36, neckHeight = 106;
  const gap = neckWidth / (visibleFrets.length - 1);
  const fretHeight = neckHeight / 5;
  const svgLines = Array.from({length:6}, (_,i) => `<line x1="${left}" y1="${top + i*fretHeight}" x2="${left+neckWidth}" y2="${top + i*fretHeight}" class="${i === 0 ? 'diagram-nut-line' : 'diagram-fret-line'}"/>`).join('');
  const fretMarkers = Array.from({length:5}, (_,i) => `<text x="${left-13}" y="${top + (i+.5)*fretHeight + 3}" class="diagram-fret-marker">${i + useWindow + 1}ª</text>`).join('');
  const svgStrings = visibleFrets.map((fret,index) => {
    const x = left + index*gap;
    const stringWidth = index === 0 || index === visibleFrets.length-1 ? 1.7 : 1;
    const finger = fret > 0 ? `<circle cx="${x}" cy="${top + (fret-.5)*fretHeight}" r="8" class="diagram-finger-svg"/><text x="${x}" y="${top + (fret-.5)*fretHeight + 3}" class="diagram-finger-number">${fingers[index] || 1}</text>` : '';
    const bottomY = top + neckHeight + 21;
    const marker = fret < 0 ? `<text x="${x}" y="${bottomY}" class="diagram-mute-svg">×</text>` : `<circle cx="${x}" cy="${bottomY-4}" r="${rootMarkers[index] ? 5 : 4}" class="${rootMarkers[index] ? 'diagram-root-svg' : 'diagram-open-svg'}"/>`;
    return `<line x1="${x}" y1="${top}" x2="${x}" y2="${top+neckHeight}" stroke-width="${stringWidth}" class="diagram-string-svg"/>${finger}${marker}`;
  }).join('');
  const labels = instrument === 'ukulele' ? '' : visibleFrets.map((_,i) => `<text x="${left+i*gap}" y="${top+neckHeight+36}" class="diagram-string-label">${strings[i]}</text>`).join('');
  return `<div class="fretboard diagram-card"><div class="fret-label">${useWindow ? `${useWindow+1}ª casa` : '1ª casa'}</div><svg class="chord-diagram" viewBox="0 0 ${width} 178" role="img" aria-label="Diagrama de ${esc(parts.symbol || '')}">${useWindow ? `<text x="${width-8}" y="12" text-anchor="end" class="diagram-position-label">${useWindow+1}ª casa</text>` : ''}<rect x="${left}" y="${top}" width="${neckWidth}" height="${neckHeight}" class="diagram-neck-svg"/>${fretMarkers}${svgLines}${svgStrings}${labels}</svg></div><p class="dictionary-caption">Corda mais grossa à esquerda. Os números mostram os dedos; <strong>●</strong> é a tônica, <strong>○</strong> corda solta e <strong>×</strong> corda abafada.</p>`;
}

async function submitAdjustmentRequest(event){
  event.preventDefault();
  const kind=document.querySelector('#request-kind')?.value || 'other';
  const message=document.querySelector('#request-message')?.value.trim() || '';
  const errorBox=document.querySelector('#request-error');
  const submit=event.submitter;if(submit)submit.disabled=true;
  try{
    const response=await fetch('/api/requests',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({songId:selectedId,kind,message})});
    const result=await response.json();if(!response.ok)throw new Error(result.error||'Não foi possível enviar a solicitação.');
    if(isAdmin)adjustmentRequests.unshift(result);
    document.querySelector('#request-dialog')?.close();showToast('Solicitação enviada aos administradores.');
  }catch(error){if(errorBox)errorBox.textContent=error.message;if(submit)submit.disabled=false;}
}

async function loginAdmin(event) {
  event.preventDefault();
  const password = document.querySelector('#admin-password')?.value || '';
  const endpoint = setupRequired ? '/api/auth/setup' : '/api/auth/login';
  const errorBox = document.querySelector('#auth-error');
  const submit = event.submitter;
  if (submit) { submit.disabled = true; submit.textContent = setupRequired ? 'Criando…' : 'Entrando…'; }
  try {
    const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Não foi possível validar o acesso.');
    isAdmin = true; setupRequired = false;
    if (currentPage === 'import') importNotice = '';
    if (currentPage === 'home') currentPage = 'import';
    await loadLibrary();
    showToast('Acesso de administrador liberado neste navegador.');
  } catch (error) {
    if (errorBox) errorBox.textContent = error.message;
    if (submit) { submit.disabled = false; submit.textContent = setupRequired ? 'Criar acesso' : 'Entrar'; }
  }
}

async function submitAccount(event){
  event.preventDefault();
  const errorBox=document.querySelector('#account-error');
  const payload={email:document.querySelector('#account-email')?.value.trim(),password:document.querySelector('#account-password')?.value || ''};
  if(accountMode==='register'){
    payload.name=document.querySelector('#account-name')?.value.trim();
    payload.instruments=[...document.querySelectorAll('[name="account-instrument"]:checked')].map(input=>input.value);
    payload.passwordConfirm=document.querySelector('#account-password-confirm')?.value || '';
    const policyError=passwordPolicyMessage(payload.password);if(policyError){errorBox.textContent=policyError;return;}
    if(payload.password!==payload.passwordConfirm){errorBox.textContent='A confirmação da senha não coincide.';return;}
  }
  const submit=event.submitter;if(submit)submit.disabled=true;
  try{
    const response=await fetch(accountMode==='register'?'/api/account/register':'/api/account/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const raw=await response.text();
    let result={};
    try{result=raw?JSON.parse(raw):{};}catch{result={error:response.ok?'Resposta inválida do servidor.':'Servidor indisponível no momento. Tente novamente em instantes.'};}
    if(!response.ok)throw new Error(result.error||'Não foi possível acessar a conta.');
    currentUser=result.user;await loadLibrary();showToast(accountMode==='register'?'Cadastro enviado para aprovação.':'Conta conectada.');
  }catch(error){errorBox.textContent=error.message;if(submit)submit.disabled=false;}
}

async function submitProfile(event){
  event.preventDefault();
  const errorBox=document.querySelector('#profile-error'),submit=event.submitter;
  const instruments=[...document.querySelectorAll('[name="profile-instrument"]:checked')].map(input=>input.value);
  if(!instruments.length){if(errorBox)errorBox.textContent='Selecione pelo menos um instrumento ou função.';return;}
  const requestedPassword=document.querySelector('#profile-new-password')?.value||'';
  if(requestedPassword){const policyError=passwordPolicyMessage(requestedPassword);if(policyError){errorBox.textContent=policyError;return;}if(requestedPassword!==(document.querySelector('#profile-password-confirm')?.value||'')){errorBox.textContent='A confirmação da nova senha não coincide.';return;}}
  if(submit)submit.disabled=true;
  try{
    const body=new FormData();body.set('instruments',JSON.stringify(instruments));body.set('email',document.querySelector('#profile-email')?.value.trim()||currentUser.email);
    body.set('currentPassword',document.querySelector('#profile-current-password')?.value||'');body.set('newPassword',document.querySelector('#profile-new-password')?.value||'');body.set('passwordConfirm',document.querySelector('#profile-password-confirm')?.value||'');
    const photo=document.querySelector('#profile-photo')?.files?.[0];if(photo){const direct=await directUpload(photo,'profiles');if(direct)body.set('photoBlobUrl',direct.blobUrl);else body.set('photo',photo);}
    const response=await fetch('/api/account/profile',{method:'PATCH',body});
    const result=await apiResult(response,'Não foi possível salvar o perfil.');if(!response.ok)throw new Error(result.error||'Não foi possível salvar o perfil.');
    currentUser=result;await loadLibrary();showToast('Perfil atualizado.');
  }catch(error){if(errorBox)errorBox.textContent=error.message;if(submit)submit.disabled=false;}
}

function showLoginScreen(){
  currentUser=null;
  isAdmin=false;
  accountMode='login';
  selectedId=null;
  activeServiceId=null;
  openServiceId=null;
  currentPage='home';
  adminMenuOpen='';
  document.querySelectorAll('dialog[open]').forEach(dialog=>dialog.close());
  render();
  window.scrollTo({top:0,behavior:'instant'});
}

async function logoutAccount(){
  try{await fetch('/api/account/logout',{method:'POST'});}catch{}
  await clearProtectedCache().catch(()=>{});
  showLoginScreen();
}

async function logoutAdmin() {
  try { await fetch('/api/auth/logout', { method: 'POST' }); } catch { /* encerra o estado local mesmo offline */ }
  await clearProtectedCache().catch(()=>{});
  showLoginScreen();
}

function showToast(message) {
  const toast = document.querySelector('#toast');
  if (!toast) return;
  toast.textContent = message; toast.classList.add('show');
  clearTimeout(showToast.timer); showToast.timer = setTimeout(() => toast.classList.remove('show'), 4000);
}

window.addEventListener('online', () => { render(); syncPending(); });
window.addEventListener('offline', render);
document.addEventListener('gesturestart',event=>event.preventDefault(),{passive:false});
document.addEventListener('click',event=>{
  if(event.target.closest('.session-info'))return;
  document.querySelectorAll('.session-info-popover').forEach(item=>item.hidden=true);
  document.querySelectorAll('[data-help-toggle]').forEach(item=>item.setAttribute('aria-expanded','false'));
});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refreshAccessState();});
setInterval(refreshAccessState,60000);
if ('serviceWorker' in navigator) window.addEventListener('load', async () => {
  const cacheMarker = 'cifras-cache-version-18';
  if (localStorage.getItem(cacheMarker) !== 'ok') {
    const registrations = await navigator.serviceWorker.getRegistrations().catch(() => []);
    await Promise.all(registrations.map((registration) => registration.unregister().catch(() => false)));
    const cacheNames = await caches.keys().catch(() => []);
    await Promise.all(cacheNames.filter((name) => name.startsWith('cifras-')).map((name) => caches.delete(name)));
    localStorage.setItem(cacheMarker, 'ok');
    location.reload();
    return;
  }
  if (!import.meta.env.DEV) navigator.serviceWorker.register('/sw.js').catch(() => {});
});
loadBranding(()=>isAdmin);
loadLibrary();
