export const parts = ['Estrofe', 'Pré-coro', 'Coro', 'Ponte', 'Introdução', 'Interlúdio', 'Solo', 'Final'];
export const phraseInset = 18;
const transposeNotes = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
export function normalizeChordSymbol(value) {
  let symbol = String(value ?? '').trim().replaceAll('♯','#').replaceAll('♭','b');
  // Corrige a grafia antiga Cm# para C#m sem confundir o M maiúsculo de 7M.
  symbol = symbol.replace(/^([a-gA-G])m([#b])/, (_,root,accidental) => `${root.toUpperCase()}${accidental}m`);
  symbol = symbol.replace(/^([a-g])/, root => root.toUpperCase());
  symbol = symbol.replace(/\/([a-g])([#b]?)/g, (_,root,accidental) => `/${root.toUpperCase()}${accidental}`);
  return symbol;
}
export function originalKeyFromFirstPhrase(score, fallback = 'C') {
  const lines = String(score?.text || '').split('\n');
  const chords = Array.isArray(score?.chords) ? score.chords : [];
  for (let line=0; line<lines.length; line++) {
    if (!lines[line].trim()) continue;
    const first = chords.filter(chord => chord.line === line)
      .sort((left,right) => (left.position ?? 0) - (right.position ?? 0))[0];
    const root = normalizeChordSymbol(first?.symbol).match(/^([A-G])([#b♯♭]?)/);
    if (root) return (root[1] + root[2]).replace('♯','#').replace('♭','b');
  }
  return fallback;
}
export function songNeedsChords(song) {
  const chords = Array.isArray(song?.chords) ? song.chords : [];
  let phrasesWithoutChords = 0;
  for (const [line,text] of String(song?.text || '').split('\n').entries()) {
    if (!text.trim()) continue;
    const hasChord = chords.some(chord => chord.line === line && isChord(chord.symbol));
    if (!hasChord && ++phrasesWithoutChords >= 3) return true;
  }
  return false;
}
export function transposeChord(symbol, semitones, flats = false) {
  symbol = normalizeChordSymbol(symbol);
  const match = symbol.match(/^([A-G])([#b♯♭]?)(.*)$/);
  if (!match) return symbol;
  const [, letter, accidental, rest] = match;
  const slash = rest.match(/^(.*)\/([A-G])([#b♯♭]?)$/);
  const suffix = slash ? slash[1] : rest;
  const bassLetter = slash?.[2];
  const bassAccidental = slash?.[3];
  const index = note => transposeNotes.indexOf(note.replace('♭','b').replace('♯','#').replace('Db','C#').replace('Eb','D#').replace('Gb','F#').replace('Ab','G#').replace('Bb','A#'));
  const spell = n => (flats ? ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'] : transposeNotes)[((n%12)+12)%12];
  const root = index(letter+accidental);
  if (root < 0) return symbol;
  const bass = bassLetter ? `/${spell(index(bassLetter+(bassAccidental||''))+semitones)}` : '';
  return `${spell(root+semitones)}${suffix}${bass}`;
}
const chordPattern = /^[A-G][#b♯♭]?(?:(?:maj|min|sus|dim|aug|add|omit|no|m|M|Δ|°|º|ø|[+\-#b♯♭\d(),])|\/(?=\d))*(?:\/[A-G][#b♯♭]?)?$/;
export const isChord = value => chordPattern.test(normalizeChordSymbol(value));
export function parseScore(source, initialPart = 'Estrofe') {
  const rows = [];
  let waiting = null;
  let part = initialPart;
  function push(text, chords = waiting || []) {
    rows.push({ text, chords, part });
    waiting = null;
  }
  for (const line of source.replace(/\r\n?/g, '\n').split('\n')) {
    const label = line.trim().replace(/^\[|\]$|:$/g, '').toLocaleLowerCase('pt-BR');
    const section = label === 'refrão' ? 'Coro' : parts.find(name => name.toLocaleLowerCase('pt-BR') === label);
    if (section) {
      if (waiting) push('');
      part = section;
      continue;
    }
    const tokens = [...line.matchAll(/\S+/g)];
    if (tokens.length && tokens.every(token => isChord(token[0]))) {
      if (waiting) push('');
      waiting = tokens.map(token => ({ symbol:normalizeChordSymbol(token[0]), position:token.index, offsetText:line.slice(0,token.index) }));
      continue;
    }
    const chords = waiting || [];
    let removed = 0;
    const text = line.replace(/\[([^\]\n]+)\]/g, (whole, symbol, index) => {
      if (!isChord(symbol)) return whole;
      chords.push({symbol:normalizeChordSymbol(symbol), position:index - removed});
      removed += whole.length;
      return '';
    });
    push(text, chords);
  }
  if (waiting) push('');
  return packRows(rows);
}
export function parseCifraClubScore(source, marks) {
  const lines = String(source).replace(/\r\n?/g,'\n').split('\n');
  const rows = [];
  let waiting = null, part = 'Estrofe';
  const markedLines = new Map();
  for (const mark of marks || []) {
    if (!isChord(mark.symbol) || !Number.isInteger(mark.position) || mark.position < 0) continue;
    if (!markedLines.has(mark.line)) markedLines.set(mark.line, []);
    markedLines.get(mark.line).push({...mark,symbol:normalizeChordSymbol(mark.symbol)});
  }
  function normalize(value) { return value.replace(/[\u200b\ufeff]/g,'').replace(/\u00a0/g,' ').replace(/\t/g,'    '); }
  function chordsOn(line, index) {
    const tagged = markedLines.get(index);
    if (tagged?.length) return tagged.map(mark => ({symbol:mark.symbol, position:normalize(line.slice(0,mark.position)).length}));
    // Parênteses de repetição são removidos; extensões como G7(13) permanecem.
    return [...normalize(line).matchAll(/\S+/g)].flatMap(token => {
      let symbol = token[0], inset = 0;
      while (/^[([]/.test(symbol)) { symbol=symbol.slice(1); inset++; }
      symbol=symbol.replace(/\]+$/,'');
      while (symbol.endsWith(')') && (symbol.match(/\)/g)||[]).length > (symbol.match(/\(/g)||[]).length) symbol=symbol.slice(0,-1);
      return isChord(symbol) ? [{symbol:normalizeChordSymbol(symbol),position:token.index+inset}] : [];
    });
  }
  function remainder(line, chords) {
    let value = line;
    for (const chord of [...chords].sort((a,b)=>b.position-a.position)) value=value.slice(0,chord.position)+' '.repeat(chord.symbol.length)+value.slice(chord.position+chord.symbol.length);
    return value.replace(/\((?:passagem|repete|repetir|\d+\s*x)[^)]*\)/gi,'').replace(/\b\d+\s*x\b/gi,'').replace(/[\s()[\]|:.,\-–]+/g,'');
  }
  const excluded = new Set();
  const tab = line => /^\s*(?:[eEABGD][b#]?\s*\|?\s*)?[-─]{2,}[-─\d\s|hHpPbBrR~xX/\\().]*\|?\s*$/.test(line) || /^\s*[eEABGD][b#]?\s*\|[-─\d\s|hHpPbBrR~xX/\\().]+$/.test(line);
  const arrows = line => /[↑↓⇧⇩⬆⬇↕]/.test(line) && !/[a-zÀ-ÿ]/i.test(line);
  for (let i=0;i<lines.length;i++) {
    const line=normalize(lines[i]);
    if (tab(line)) {
      excluded.add(i);
      // As cifras imediatamente acima de um desenho pertencem à tablatura.
      for (let j=i-1;j>=0;j--) {
        const prev=normalize(lines[j]), chords=chordsOn(lines[j],j);
        if (!prev.trim() || (chords.length && !remainder(prev,chords))) excluded.add(j);
        else break;
      }
    }
    if (arrows(line) || /\b\d+(?:[.,]\d+)?\s*bpm\b/i.test(line)) {
      excluded.add(i);
      for (let j=i+1;j<lines.length && /^[\s\d|.,:;&+e↑↓⇧⇩⬆⬇↕-]*$/.test(normalize(lines[j]));j++) excluded.add(j);
    }
    if (/^\s*\[Tab\b/i.test(line)) excluded.add(i);
  }
  function push(text, chords = waiting || []) {
    if (text.trim() || chords.length || (rows.length && rows.at(-1).text.trim())) rows.push({text,chords,part});
    waiting=null;
  }
  for (let i=0;i<lines.length;i++) {
    if (excluded.has(i)) continue;
    let line=normalize(lines[i]);
    const heading=line.match(/^\s*\[([^\]]+)\]\s*/);
    const taggedLine = markedLines.has(i);
    let chords=chordsOn(lines[i],i);
    if (heading && !isChord(heading[1])) {
      const label=heading[1].toLocaleLowerCase('pt-BR');
      if (waiting) push('');
      if (/pré[- ]?(refrão|coro)/.test(label)) part='Pré-coro';
      else if (/refrão|coro/.test(label)) part='Coro';
      else if (/parte|estrofe|verso/.test(label)) part='Estrofe';
      else if (/intro/.test(label)) part='Introdução';
      else if (/passagem|interlúdio/.test(label)) part='Interlúdio';
      else if (/ponte/.test(label)) part='Ponte';
      else if (/solo/.test(label)) part='Solo';
      else if (/final/.test(label)) part='Final';
      line=line.slice(heading[0].length);
      chords=chords.filter(c=>c.position>=heading[0].length).map(c=>({...c,position:c.position-heading[0].length}));
      if (!line.trim()) continue;
    }
    if (chords.length && !taggedLine && !remainder(line,chords)) {
      if (waiting) push('');
      waiting=chords;
      continue;
    }
    if (!line.trim()) { push(''); continue; }
    if (/^\s*(?:\((?:repete|repetir|passagem|\d+\s*x)[^)]*\)|\d+\s*x|Tom\s*:.*|Capotraste\s*:.*|Afinação\s*:.*)\s*$/i.test(line)) continue;
    // Cifras entre colchetes na colagem manual também são aceitas.
    const inline=waiting || (taggedLine ? chords : []);
    let removed=0;
    line=line.replace(/\[([^\]\n]+)\]/g,(whole,symbol,index)=>{
      if (!isChord(symbol)) return whole;
      inline.push({symbol:normalizeChordSymbol(symbol),position:index-removed}); removed+=whole.length; return '';
    });
    push(line,inline);
  }
  if (waiting) push('');
  while (rows.length && !rows.at(-1).text.trim() && !rows.at(-1).chords.length) rows.pop();
  for (const row of rows) for (const chord of row.chords) {
    if (chord.position>row.text.length) chord.offsetText=row.text+' '.repeat(chord.position-row.text.length);
  }
  return packRows(rows);
}
export function unpackRows(song) {
  const rows = String(song.text || '').split('\n').map((text, i) => ({
    text, part: song.parts?.[i] ?? 'Estrofe', bold: song.bold?.[i] || [], chords:[]
  }));
  for (const {line, ...chord} of song.chords || []) {
    if (rows[line]) rows[line].chords.push({...chord,symbol:normalizeChordSymbol(chord.symbol)});
  }
  return rows;
}
export function packRows(rows) {
  return {
    text:rows.map(row => row.text).join('\n'),
    parts:rows.map(row => row.part),
    bold:rows.map(row => row.bold || []),
    chords:rows.flatMap((row,line) => row.chords.map(chord => ({...chord,line})))
  };
}
function lyricRuns(text, ranges, visit) {
  let at = 0;
  for (const range of ranges || []) {
    if (!Array.isArray(range) || !range.every(Number.isInteger)) continue;
    const start = Math.max(at, range[0]), end = Math.min(text.length, range[1]);
    if (start >= end) continue;
    if (start > at) visit(text.slice(at,start), false);
    visit(text.slice(start,end), true);
    at = end;
  }
  if (at < text.length) visit(text.slice(at), false);
}
export function lyricHtml(text, bold, escape) {
  let html = '';
  lyricRuns(text, bold, (part, strong) => { html += strong ? '<strong>'+escape(part)+'</strong>' : escape(part); });
  return html;
}
export function lyricWidth(text, bold, measure) {
  let width = 0;
  lyricRuns(text, bold, (part,strong) => { width += measure(part,strong); });
  return width;
}
export function chordX(chord, lyric, measure, bold) {
  const prefix = chord.offsetText ?? lyric.slice(0, chord.position);
  const anchor = lyric.slice(0,chord.position);
  const change = bold?.length ? lyricWidth(anchor,bold,measure) - measure(anchor) : 0;
  const aligned = measure(prefix) + change + (Number(chord.fine) || 0) * measure('M');
  return Math.max(0, aligned + (chord.position > 0 || chord.leading ? phraseInset : 0));
}
export function placeChord(chord, text, x, measure, bold) {
  const width = Math.max(0, x - phraseInset);
  let low = 0, high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (lyricWidth(text.slice(0, mid),bold,measure) <= width) low = mid;
    else high = mid - 1;
  }
  delete chord.offsetText;
  chord.position = low;
  // A primeira letra fica depois da margem reservada para a antecipação.
  // Mantemos uma pequena tolerância para o ponteiro soltar exatamente sobre ela.
  chord.leading = x > 6 && low === 0;
  chord.fine = (width - lyricWidth(text.slice(0, low),bold,measure)) / (measure('M') || 1);
}
export function bindDrag(button, move, finish) {
  let drag;
  button.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    drag = {id:event.pointerId, start:event.clientX, left:button.offsetLeft, moved:false};
    button.setPointerCapture(event.pointerId);
  });
  button.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    const distance = event.clientX - drag.start;
    if (!drag.moved && Math.abs(distance) < 3) return;
    drag.moved = true;
    move(Math.max(0, drag.left + distance));
  });
  button.addEventListener('pointerup', event => {
    if (!drag || event.pointerId !== drag.id) return;
    if (drag.moved) {
      const suppress = e => { e.preventDefault(); e.stopImmediatePropagation(); };
      button.addEventListener('click', suppress, {capture:true,once:true});
      setTimeout(() => button.removeEventListener('click', suppress, true), 0);
      finish(Math.max(0, drag.left + event.clientX - drag.start));
    }
    drag = null;
  });
  button.addEventListener('pointercancel', () => {
    if (drag?.moved) move(drag.left);
    drag = null;
  });
}

