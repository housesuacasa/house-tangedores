import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { extractScore } from './cifraclub.mjs';
import { parseScore,parseCifraClubScore,normalizeChordSymbol,originalKeyFromFirstPhrase,songNeedsChords,transposeChord } from './src/score.js';

test('corrige acidentes escritos depois do menor',()=>{
  assert.equal(normalizeChordSymbol('Cm#'),'C#m');
  assert.equal(normalizeChordSymbol('Fm#'),'F#m');
  assert.equal(transposeChord('Cm#',0),'C#m');
  const score=parseScore('Cm#  Fm#\nFrase de teste');
  assert.deepEqual(score.chords.map(chord=>chord.symbol),['C#m','F#m']);
});

test('normaliza notas digitadas em minúsculo sem alterar a qualidade',()=>{
  assert.equal(normalizeChordSymbol('dm7'),'Dm7');
  assert.equal(normalizeChordSymbol('c#m'),'C#m');
  assert.equal(normalizeChordSymbol('dbm7'),'Dbm7');
  assert.equal(normalizeChordSymbol('dm7M'),'Dm7M');
  assert.equal(normalizeChordSymbol('g/b'),'G/B');
});

test('o tom original vem da primeira cifra da primeira frase cantada',()=>{
  const score=parseScore('E  B\n\nC#m   B4\nAntes de eu falar\nA9\nTu cantavas sobre mim');
  assert.equal(originalKeyFromFirstPhrase(score),'C#');
  assert.equal(originalKeyFromFirstPhrase({text:'Frase',chords:[{line:0,position:8,symbol:'F#m'},{line:0,position:0,symbol:'A/C#'}]}),'A');
});

test('marca música quando três ou mais frases não possuem cifra',()=>{
  assert.equal(songNeedsChords({text:'Primeira frase\nSegunda frase',chords:[]}),false);
  assert.equal(songNeedsChords({text:'Primeira frase\nSegunda frase\nTerceira frase',chords:[]}),true);
  assert.equal(songNeedsChords({text:'Uma\nDuas\nTrês\nQuatro',chords:[{line:1,position:0,symbol:'C'}]}),true);
  assert.equal(songNeedsChords({text:'Uma\nDuas\nTrês\nQuatro',chords:[{line:1,position:0,symbol:'C'},{line:3,position:0,symbol:'G'}]}),false);
  assert.equal(songNeedsChords({text:'Primeira frase',chords:[{line:0,position:0,symbol:'C#m'}]}),false);
  assert.equal(songNeedsChords({text:'',chords:[]}),false);
});

test('extrai apenas a cifra principal e preserva acordes, posições e frases', () => {
  const payload = extractScore(`<h1>Canção de teste</h1><aside>70 bpm ↓ ↑ 1 2 3 4</aside>
    <pre data-chord-content="true">[Intro]
( <b>C7M</b>  <b>G/B</b> )
Frase inventada
[Refrão Final]
 <b>Dm</b>
Outra frase
[Tab - Intro]
<span class="tab"><b>A</b>
E|----0----|
B|----1----|</span>
[Primeira Parte 2 / Refrão 2] 70 bpm
↓ ↑ ↑↓
1 | 2 | 3 | 4
[Segunda Parte]
<b>F</b>
Mais uma frase
(Resposta cantada)</pre><footer>Publicidade</footer>`, 'https://www.cifraclub.com.br/teste/teste/');
  const score = parseCifraClubScore(payload.text, payload.marks);
  assert.deepEqual(score.text.split('\n').filter(Boolean), ['Frase inventada','Outra frase','Mais uma frase','(Resposta cantada)']);
  assert.deepEqual(score.chords.map(c=>[c.symbol,c.position]), [['C7M',2],['G/B',7],['Dm',1],['F',0]]);
  assert.equal(score.parts[1], 'Coro');
});

test('colagem manual ignora tablatura, suas cifras e batidas, mas mantém extensões', () => {
  const score = parseCifraClubScore(' C     D\nE|----0---|\nB|----1---|\n[Refrão] 70 bpm\n↓ ↑ ↓\n1 | 2 | 3 | 4\n[Passagem]\n( G7(13)  G/B )\nUma frase de teste\n[Dm]Outra frase');
  assert.equal(score.text, 'Uma frase de teste\nOutra frase');
  assert.deepEqual(score.chords.map(c=>c.symbol), ['G7(13)','G/B','Dm']);
  assert.equal(score.parts[0], 'Interlúdio');
  assert.equal(score.chords[0].position, 2);
});

test('marcações HTML identificam acordes junto a indicação de passagem', () => {
  const payload=extractScore('<pre data-chord-content="true"> <b>C</b>   <b>Am7</b> (passagem)\nFrase de teste</pre>', '');
  const score=parseCifraClubScore(payload.text,payload.marks);
  assert.equal(score.text,'Frase de teste');
  assert.deepEqual(score.chords.map(c=>c.symbol),['C','Am7']);
});

test('usa o maior bloco pre como alternativa quando a página muda a marcação', () => {
  const payload=extractScore('<pre>menu curto</pre><main><pre class="novo-formato"><b>C#m</b>  <b>A9</b>\nUma frase suficientemente longa para ser uma música\n<b>E</b>\nOutra frase da música</pre></main>', 'https://www.cifraclub.com.br/teste/novo-formato/');
  const score=parseCifraClubScore(payload.text,payload.marks);
  assert.equal(score.text,'Uma frase suficientemente longa para ser uma música\nOutra frase da música');
  assert.deepEqual(score.chords.map(c=>c.symbol),['C#m','A9','E']);
});

test('extrai o formato atual do Cifra Club com data-chord-name', () => {
  const payload = extractScore(`<h1>A Alegria do Senhor</h1>
    <pre class="_crVx" data-chord-content="true" data-song-part="true">
      <div class="kvMV">​INTRO:<b data-chord-name="A">A</b> <b data-chord-name="Bm">Bm</b>
      </div><div class="kvMV">​        <b data-chord-name="D/F#">D/F#</b>
      ​A ALEGRIA DO SENHOR ESTÁ AQUI</div>
    </pre>`, 'https://www.cifraclub.com.br/xandao-de-deus/a-alegria-do-senhor/');
  const score = parseCifraClubScore(payload.text, payload.marks);
  assert.equal(payload.title, 'A Alegria do Senhor');
  assert.match(score.text, /A ALEGRIA DO SENHOR ESTÁ AQUI/);
  assert.deepEqual(payload.marks.map(c=>c.symbol), ['A','Bm','D/F#']);
  assert.ok(score.chords.some(c=>c.symbol === 'D/F#'));
});

const main = readFileSync(new URL('./src/main.js',import.meta.url),'utf8');
function editorHarness() {
  const elements=new Map();
  const element=id=>{
    if (!elements.has(id)) elements.set(id,{value:'',disabled:false,showModal(){this.open=true;},close(){this.open=false;},setAttribute(){},focus(){}});
    return elements.get(id);
  };
  element('#song-url').value='https://www.cifraclub.com.br/teste/teste/';
  const context=vm.createContext({
    document:{querySelector:element}, isAdmin:true, structuredClone,
    crypto:{randomUUID:()=> 'draft-id'}, keys:['C'],esc:s=>s,measureTextPx:()=>0,
    navigator:{onLine:true}, songs:[],editorSong:null,selectedId:null,targetKey:null,importNotice:'',
    parseCifraClubScore,originalKeyFromFirstPhrase, queue:[],syncCount:0, render(){},showToast(){},
    fetch:async()=>({ok:true,headers:{get:()=> 'application/json'},json:async()=>({title:'Teste',text:'C\nFrase de teste'})}),
    editPhrases:(_el,song)=>()=>({text:song.text,chords:song.chords,parts:song.parts}),
  });
  vm.runInContext('function queueSong(song,action){queue.push({song,action})} async function syncPending(){syncCount++} async function saveExisting(){throw new Error("draft is not an update")}',context);
  vm.runInContext(main.slice(main.indexOf('function openEditor('),main.indexOf('async function saveExisting(')),context);
  vm.runInContext(main.slice(main.indexOf('async function importFromUrl('),main.indexOf('function openChord(')),context);
  return {context,element};
}
test('importação abre rascunho sem gravar; cancelar não cria música',async()=>{
  const {context,element}=editorHarness();
  await vm.runInContext('importFromUrl(false)',context);
  assert.equal(element('#edit-dialog').open,true);
  assert.equal(element('#editor-heading').textContent,'Revisar música importada');
  await element('#edit-form').onsubmit({submitter:{value:'cancel'}});
  element('#edit-dialog').close();
  assert.equal(context.songs.length,0);
  assert.equal(context.queue.length,0);
  assert.equal(context.syncCount,0);
});
test('salvar rascunho cria uma única música mesmo com duplo clique',async()=>{
  const {context,element}=editorHarness();
  await vm.runInContext('importFromUrl(false)',context);
  element('#edit-title').value='Título revisado'; element('#edit-key').value='C';
  element('#edit-review').checked=true;
  const event={submitter:{id:'save-song'},preventDefault(){}};
  await Promise.all([element('#edit-form').onsubmit(event),element('#edit-form').onsubmit(event)]);
  assert.equal(context.songs.length,1);
  assert.equal(context.queue.length,1);
  assert.equal(context.queue[0].action,'create');
  assert.equal(context.songs[0].title,'Título revisado');
  assert.equal(context.songs[0].needsReview,true);
  assert.equal(context.syncCount,1);
  assert.equal(element('#edit-dialog').open,false);
});

