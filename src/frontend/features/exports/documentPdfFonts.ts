const FONT_DIRECTORY = '/fonts/inter/pdf/';
const MAX_FONT_BYTES = 1024 * 1024;
const MAX_CJK_FONT_BYTES = 20 * 1024 * 1024;
const FONT_FILES = {
  'Inter-Regular.ttf': 'normal',
  'Inter-Bold.ttf': 'bold',
  'Inter-Italic.ttf': 'italics',
  'Inter-BoldItalic.ttf': 'bolditalics',
  'RobotoMono-Regular.woff2': 'normal'
};
const CJK_FONT_FILES = ['NotoSansCJKjp-Regular.otf', 'NotoSansCJKjp-Bold.otf'];

let fontPromise: any;
let cjkFontPromise: any;

async function readFont(response: any, name: any, maxBytes = MAX_FONT_BYTES) {
  if (!response.ok) throw new Error(`Could not load PDF font ${name} (${response.status}).`);
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new Error(`PDF font ${name} exceeds the size limit.`);
  }
  if (!response.body) throw new Error(`PDF font ${name} has no response body.`);

  const reader = response.body.getReader();
  const chunks: any[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new Error(`PDF font ${name} exceeds the size limit.`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

function registerFonts(pdfMake: any, entries: any, families: any) {
  pdfMake.addVirtualFileSystem(entries);
  pdfMake.fonts = { ...(pdfMake.fonts || {}), ...families };
}

async function loadFonts(pdfMake: any) {
  const entries = await Promise.all(Object.keys(FONT_FILES).map(async name => {
    const path = name.startsWith('RobotoMono-') ? `/fonts/roboto-mono/${name}` : `${FONT_DIRECTORY}${name}`;
    const response = await fetch(path, { credentials: 'same-origin' });
    return [name, await readFont(response, name)];
  }));
  registerFonts(pdfMake, Object.fromEntries(entries), {
    Inter: Object.fromEntries(Object.entries(FONT_FILES).filter(([name]) => name.startsWith('Inter-')).map(([name, face]) => [face, name])),
    Code: { normal: 'RobotoMono-Regular.woff2', bold: 'RobotoMono-Regular.woff2', italics: 'RobotoMono-Regular.woff2', bolditalics: 'RobotoMono-Regular.woff2' }
  });
}

async function loadCjkFonts(pdfMake: any) {
  const entries = await Promise.all(CJK_FONT_FILES.map(async name => {
    const response = await fetch(`/fonts/noto/pdf/${name}`, { credentials: 'same-origin' });
    return [name, await readFont(response, name, MAX_CJK_FONT_BYTES)];
  }));
  registerFonts(pdfMake, Object.fromEntries(entries), {
    NotoSansCJKjp: {
      normal: 'NotoSansCJKjp-Regular.otf', bold: 'NotoSansCJKjp-Bold.otf',
      italics: 'NotoSansCJKjp-Regular.otf', bolditalics: 'NotoSansCJKjp-Bold.otf'
    }
  });
}

/** Load static Inter faces on demand for a browser PDF export. */
export async function loadDocumentPdfFonts(pdfMake: any, { includeCjk = false }: any = {}) {
  if (!fontPromise) {
    fontPromise = loadFonts(pdfMake).catch(error => {
      fontPromise = undefined;
      throw error;
    });
  }
  await fontPromise;
  if (!includeCjk) return;
  if (!cjkFontPromise) {
    cjkFontPromise = loadCjkFonts(pdfMake).catch(error => {
      cjkFontPromise = undefined;
      throw error;
    });
  }
  return cjkFontPromise;
}
