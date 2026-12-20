const allowedHosts = new Set(['www.cifraclub.com.br','cifraclub.com.br','m.cifraclub.com.br']);
const retryableStatus = new Set([408,425,429,500,502,503,504]);
const browserHeaders = {
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.7',
  'Cache-Control': 'no-cache',
  Referer: 'https://www.cifraclub.com.br/',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'same-origin',
  'Sec-Fetch-User': '?1',
  'Upgrade-Insecure-Requests': '1',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36',
};
const wait = (milliseconds) => new Promise(resolve => setTimeout(resolve,milliseconds));
function songUrl(value, base) {
  let url;
  try { url = new URL(value, base); } catch { throw new Error('Cole o endereço completo da música no Cifra Club.'); }
  if (!['https:','http:'].includes(url.protocol) || !allowedHosts.has(url.hostname) || url.port || url.username || url.password)
    throw new Error('Use um link de música do Cifra Club Brasil.');
  url.protocol = 'https:';
  url.hash = '';
  return url;
}
function plain(html) {
  const entities = {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
  return html.replace(/<!--[\s\S]*?-->/g,'').replace(/<[^>]+>/g,'')
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, (raw,key) => {
      if (key[0] !== '#') return entities[key.toLowerCase()];
      const n = /^#x/i.test(key) ? parseInt(key.slice(2),16) : Number(key.slice(1));
      return n <= 0x10ffff ? String.fromCodePoint(n) : raw;
    }).replace(/\u00a0/g,' ').replace(/[\u200b\ufeff]/g,'');
}
function decodeTransportHtml(value) {
  return String(value || '')
    .replace(/\\u003[cC]/g,'<').replace(/\\u003[eE]/g,'>')
    .replace(/\\u0026/g,'&').replace(/\\u0022/g,'"').replace(/\\u0027/g,"'")
    .replace(/\\\//g,'/');
}
function extractReaderScore(markdown, url) {
  const raw = String(markdown || '');
  const title = raw.match(/^Title:\s*(.+)$/im)?.[1]?.replace(/\s+-\s+Cifra Club$/i,'').trim() || '';
  const source = raw.split(/\nMarkdown Content:\s*/i)[1] || raw;
  const marks = [];
  const output = [];
  for (const sourceLine of source.split(/\r?\n/)) {
    if (!sourceLine.trim() || /^(?:Title:|URL Source:|Final URL:|Markdown Content:)/i.test(sourceLine.trim())) continue;
    let cursor = 0;
    let plainLine = '';
    const lineMarks = [];
    for (const match of sourceLine.matchAll(/\*\*([^*\n]+)\*\*/g)) {
      plainLine += sourceLine.slice(cursor, match.index).replace(/\u200b/g,'');
      const symbol = match[1].trim();
      if (/^[A-G][#b]?(?:(?:maj|min|sus|dim|aug|add|omit|no|m|M|[+\-#b\d(),])|\/[A-G][#b]?)*$/.test(symbol)) {
        lineMarks.push({symbol,position:plainLine.length});
      } else {
        plainLine += symbol;
      }
      cursor = match.index + match[0].length;
    }
    plainLine += sourceLine.slice(cursor).replace(/\u200b/g,'');
    const lyric = plainLine.trim();
    if (!lyric && !lineMarks.length) continue;
    const line = output.length;
    output.push(lyric);
    if (!lineMarks.length) continue;
    const firstText = plainLine.search(/\S/);
    const prefix = firstText >= 0 && lineMarks.every(mark => mark.position <= firstText);
    const words = [...lyric.matchAll(/\S+/g)].map(match => match.index);
    const positions = prefix && lineMarks.length > 1
      ? words.slice(-lineMarks.length)
      : lineMarks.map(mark => Math.max(0, mark.position - Math.max(0, firstText)));
    for (const [index, mark] of lineMarks.entries()) {
      marks.push({line,position:Math.max(0,positions[index] ?? 0),symbol:mark.symbol});
    }
  }
  const text = output.join('\n');
  if (!text.trim()) throw new Error('A página abriu sem letra ou cifras legíveis.');
  return {title,text,marks,sourceName:title || 'Cifra Club',sourceType:'cifraclub',relativePath:url,sourceTone:''};
}
export function extractScore(html, url) {
  html = decodeTransportHtml(html);
  const blocks = [...html.matchAll(/(<pre\b[^>]*>)([\s\S]*?)<\/pre\s*>/gi)];
  const block = blocks.find(([_,tag]) => /\bdata-chord-content\b/i.test(tag))
    || blocks.find(([_,tag,body]) => /cifra_cnt|data-chord-name|<b[ >]/i.test(tag+body))
    || blocks.map(candidate => ({candidate,size:plain(candidate[2]).trim().length}))
      .filter(item => item.size >= 40).sort((a,b) => b.size-a.size)[0]?.candidate;
  const legacy = !block && html.match(/<(?:div|section|article)\b[^>]*(?:class|id)=["'][^"']*(?:\bcifra_cnt\b|\bcifra-content\b|\bcifra_cnt_container\b)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|section|article)>/i);
  const dataBlock = !block && !legacy && html.match(/<(?:div|section|article)\b[^>]*\bdata-chord-content\b[^>]*>([\s\S]*?)<\/(?:div|section|article)>/i);
  const content = block?.[2] || legacy?.[1] || dataBlock?.[1];
  if (!content) throw new Error('A página abriu, mas o texto da cifra não foi encontrado.');
  const marked = plain(content.replace(/[\uE000\uE001]/g,'')
    .replace(/<span\b[^>]*class=["']tab["'][^>]*>[\s\S]*?<\/span>/gi,'')
    .replace(/<b\b[^>]*>([\s\S]*?)<\/b>/gi,'\uE000$1\uE001')
    .replace(/<br\b[^>]*>/gi,'\n')
    .replace(/(?<!\n)<\/div>(?=<div\b)/gi,'\n'))
    .replace(/^\s*\[Tab\s*[-–][^\]\n]*\][ \t]*$/gmi,'').replace(/\n{3,}/g,'\n\n')
    .replace(/^(?:[ \t]*\n)+|\s+$/g,'');
  const marks = [];
  const text = marked.replace(/\r\n?/g,'\n').split('\n').map((line,i) => {
    let removed = 0;
    return line.replace(/\uE000([^\uE001\n]+)\uE001/g, (_, symbol, index) => {
      marks.push({line:i,position:index-removed,symbol});
      removed += 2;
      return symbol;
    });
  }).join('\n');
  if (!text.trim()) throw new Error('A página abriu sem letra ou cifras legíveis.');
  const heading = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  const title = plain(heading || html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/\s+-\s+Cifra Club$/i,'').trim();
  const tone = plain(html.match(/<button\b[^>]*data-anchor=["']--chord-tone["'][^>]*>([\s\S]*?)<\/button>/i)?.[1] || '').trim();
  const originalKey = (tone.match(/forma de ([A-G][b#]?)/i) || tone.match(/^([A-G][b#]?)/))?.[1];
  return {title,text,marks,originalKey,sourceName:title || 'Cifra Club',sourceType:'cifraclub',relativePath:url,sourceTone:tone};
}
export async function readCifraClub(value) {
  const initialUrl = songUrl(value);
  let lastError;
  for (let attempt=0; attempt<3; attempt++) {
    const signal = AbortSignal.timeout(25000);
    const candidates = [initialUrl];
    if (initialUrl.hostname === 'www.cifraclub.com.br' || initialUrl.hostname === 'cifraclub.com.br') {
      const mobile = new URL(initialUrl);
      mobile.hostname = 'm.cifraclub.com.br';
      candidates.push(mobile);
      candidates.push(`https://r.jina.ai/http://${initialUrl.hostname}${initialUrl.pathname}`);
    }
    for (const candidate of candidates) {
      const proxy = typeof candidate === 'string';
      let url = candidate;
      try {
        for (let redirects=0; redirects<5; redirects++) {
          const response = await fetch(url,{signal,redirect:'manual',headers:browserHeaders});
          if ([301,302,303,307,308].includes(response.status)) {
            await response.body?.cancel();
            url = songUrl(response.headers.get('location'),url);
            continue;
          }
          if (!response.ok) {
            await response.body?.cancel();
            const error = new Error('O Cifra Club respondeu com o código '+response.status+'.');
            error.retryable = retryableStatus.has(response.status);
            throw error;
          }
          const chunks = [];
          let bytes = 0;
          for await (const chunk of response.body) {
            bytes += chunk.length;
            if (bytes > 12*1024*1024) throw new Error('A página é grande demais para importar.');
            chunks.push(chunk);
          }
          try {
            const body = Buffer.concat(chunks).toString('utf8');
            return proxy ? extractReaderScore(body,initialUrl.href) : extractScore(body,url.href);
          } catch (error) {
            error.retryable = true;
            throw error;
          }
        }
        throw new Error('O link redirecionou muitas vezes.');
      } catch (error) {
        if (signal.aborted) lastError = new Error('O Cifra Club demorou para responder.');
        else if (error instanceof TypeError) lastError = new Error('O servidor do app não conseguiu se conectar ao Cifra Club.');
        else lastError = error;
        // Tente os demais candidatos (incluindo o leitor alternativo) antes de desistir.
      }
    }
    const canRetry = attempt < 2 && (signal.aborted || lastError?.retryable || lastError?.message.includes('conectar'));
    if (!canRetry) throw lastError;
    await wait(500 * (attempt + 1));
  }
  throw lastError;
}

