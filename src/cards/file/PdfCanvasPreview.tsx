import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getDocument, GlobalWorkerOptions, PDFWorker, TextLayer } from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import './pdfCanvasPreview.css';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const MAX_PDF_BYTES = 25 * 1024 * 1024;
const MAX_CANVAS_PIXELS = 4_000_000;
const MAX_CANVAS_DIMENSION = 8192;
const MAX_TEXT_LAYER_CHARS = 250_000;
const MAX_TEXT_LAYER_ITEMS = 50_000;
const MAX_FIND_DOCUMENT_CHARS = 1_000_000;
const MAX_FIND_DOCUMENT_ITEMS = 100_000;
const MAX_FIND_PAGES = 500;
const MAX_FIND_RESULTS = 5_000;
const MAX_FIND_QUERY_CHARS = 200;
const MAX_RENDER_SCALE = 4;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
const ZOOM_STEP = 1.25;

const createBoundedTextContentStream = (stream: any) => {
  const reader = stream.getReader();
  let characters = 0;
  let itemCount = 0;
  let truncated = false;
  let cancelled = false;
  const cancelReader = (reason?: any) => {
    try {
      const cancellationError = reason instanceof Error ? reason : new Error('PDF text extraction stopped.');
      return reader.cancel(cancellationError).catch(() => {});
    } catch {
      return Promise.resolve();
    }
  };
  return {
    get truncated() { return truncated; },
    stream: new ReadableStream({
      async pull(controller) {
        try {
          const result = await reader.read();
          if (cancelled) return;
          if (result.done) {
            controller.close();
            return;
          }
          const items: any[] = [];
          for (const item of result.value.items || []) {
            if (typeof item?.str !== 'string') {
              if (itemCount >= MAX_TEXT_LAYER_ITEMS) { truncated = true; break; }
              items.push(item);
              itemCount += 1;
              continue;
            }
            const remaining = MAX_TEXT_LAYER_CHARS - characters;
            if (remaining <= 0 || itemCount >= MAX_TEXT_LAYER_ITEMS) {
              truncated = true;
              break;
            }
            if (item.str.length > remaining) {
              items.push({ ...item, str: item.str.slice(0, remaining) });
              characters += remaining;
              itemCount += 1;
              truncated = true;
              break;
            }
            items.push(item);
            characters += item.str.length;
            itemCount += 1;
          }
          if (cancelled) return;
          controller.enqueue({ ...result.value, items });
          if (truncated) {
            controller.close();
            cancelled = true;
            void cancelReader();
          }
        } catch (errorValue: any) {
          if (!cancelled) throw errorValue;
        }
      },
      cancel(reason) {
        cancelled = true;
        return cancelReader(reason);
      }
    })
  };
};

const readBoundedBody = async (response: any, signal: any) => {
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > MAX_PDF_BYTES) throw new Error('This PDF is too large to preview. Download it to open it.');
  if (!response.body?.getReader) throw new Error('This browser cannot preview the PDF. Download it to open it.');
  const reader = response.body.getReader();
  const chunks: any[] = [];
  let size = 0;
  try {
    while (true) {
      if (signal.aborted) throw new DOMException('PDF preview cancelled.', 'AbortError');
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PDF_BYTES) {
        await reader.cancel();
        throw new Error('This PDF is too large to preview. Download it to open it.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
};

const readPageText = async (page: any, maxChars: any, maxItems: any, signal: any) => {
  const reader = page.streamTextContent({ includeMarkedContent: true, disableNormalization: true }).getReader();
  const cancelReader = () => {
    try {
      return reader.cancel(new Error('PDF search stopped.')).catch(() => {});
    } catch {
      return Promise.resolve();
    }
  };
  let text = '';
  let characterCount = 0;
  let itemCount = 0;
  let textDivIndex = 0;
  const itemRanges: any[] = [];
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (signal.aborted) {
        void cancelReader();
        throw new DOMException('PDF search cancelled.', 'AbortError');
      }
      if (done) break;
      for (const item of value.items || []) {
        if (itemCount >= maxItems) {
          truncated = true;
          break;
        }
        itemCount += 1;
        if (typeof item?.str !== 'string') continue;
        if (characterCount >= maxChars) {
          truncated = true;
          break;
        }
        const clipped = item.str.slice(0, maxChars - characterCount);
        const start = text.length;
        text += clipped;
        itemRanges.push({ start, end: text.length, textDivIndex });
        textDivIndex += 1;
        characterCount += clipped.length;
        if (clipped.length < item.str.length) {
          truncated = true;
          break;
        }
        if (item.hasEOL) text += '\n';
      }
      if (truncated) {
        await cancelReader();
        break;
      }
    }
  } finally {
    reader.releaseLock();
  }
  return { text, itemRanges, characterCount, itemCount, truncated };
};

const getFoldedPageText = (pageEntry: any) => {
  if (pageEntry.foldedText !== undefined) {
    return {
      text: pageEntry.foldedText,
      originalStarts: pageEntry.foldedOriginalStarts,
      originalEnds: pageEntry.foldedOriginalEnds
    };
  }

  const source = pageEntry.text;
  // Whole-string casing preserves contextual rules such as Greek final sigma.
  const foldedText = source.toLowerCase();
  let originalStarts = new Uint32Array(Math.max(16, source.length));
  let originalEnds = new Uint32Array(originalStarts.length);
  let foldedLength = 0;
  const ensureMapCapacity = (required: any) => {
    if (required <= originalStarts.length) return;
    const capacity = Math.max(required, originalStarts.length * 2);
    const nextStarts = new Uint32Array(capacity);
    const nextEnds = new Uint32Array(capacity);
    nextStarts.set(originalStarts);
    nextEnds.set(originalEnds);
    originalStarts = nextStarts;
    originalEnds = nextEnds;
  };

  for (let offset = 0; offset < source.length;) {
    const codePoint = String.fromCodePoint(source.codePointAt(offset));
    const foldedPoint = codePoint.toLowerCase();
    const required = foldedLength + foldedPoint.length;
    ensureMapCapacity(required);
    for (let index = foldedLength; index < required; index += 1) {
      originalStarts[index] = offset;
      originalEnds[index] = offset + codePoint.length;
    }
    foldedLength = required;
    offset += codePoint.length;
  }

  if (foldedLength !== foldedText.length) {
    throw new Error('PDF text case mapping changed its character offsets.');
  }
  pageEntry.foldedText = foldedText;
  pageEntry.foldedOriginalStarts = originalStarts.slice(0, foldedLength);
  pageEntry.foldedOriginalEnds = originalEnds.slice(0, foldedLength);
  return {
    text: pageEntry.foldedText,
    originalStarts: pageEntry.foldedOriginalStarts,
    originalEnds: pageEntry.foldedOriginalEnds
  };
};

const findPageMatches = (pageEntry: any, query: any, remaining: any) => {
  const matches: any[] = [];
  const foldedPage = getFoldedPageText(pageEntry);
  const source = foldedPage.text;
  const needle = query.toLowerCase();
  let from = 0;
  while (matches.length < remaining) {
    const start = source.indexOf(needle, from);
    if (start < 0) break;
    const end = start + needle.length;
    const originalStart = foldedPage.originalStarts[start];
    const originalEnd = foldedPage.originalEnds[end - 1];
    const textRanges: any[] = [];
    let low = 0;
    let high = pageEntry.itemRanges.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (pageEntry.itemRanges[middle].end <= originalStart) low = middle + 1;
      else high = middle;
    }
    for (let index = low; index < pageEntry.itemRanges.length; index += 1) {
      const range = pageEntry.itemRanges[index];
      if (range.end > originalStart && range.start < originalEnd) {
        textRanges.push({
          itemIndex: range.textDivIndex,
          start: Math.max(originalStart, range.start) - range.start,
          end: Math.min(originalEnd, range.end) - range.start
        });
      }
      if (range.start >= originalEnd) break;
    }
    if (textRanges.length) matches.push({ pageNumber: pageEntry.pageNumber, textRanges });
    from = Math.max(end, start + 1);
  }
  return matches;
};

function findHighlightTextNode(container: HTMLElement, textDiv: HTMLElement, range: any) {
  if (!textDiv || !container.contains(textDiv) || range.start < 0 || range.end <= range.start) return null;
  const text = textDiv.firstChild;
  if (textDiv.childNodes.length !== 1 || text?.nodeType !== Node.TEXT_NODE) return null;
  const textNode = text as Text;
  return range.end > textNode.length ? null : textNode;
}

const applyFindHighlight = (container: any, textLayer: any, match: any, pageNumber: any) => {
  if (!container || !textLayer) return;
  container.querySelectorAll('[data-pdf-find-match]').forEach((node: any) => {
    if (node.tagName === 'MARK') {
      const parent = node.parentNode;
      if (!parent) return;
      while (node.firstChild) parent.insertBefore(node.firstChild, node);
      parent.removeChild(node);
      parent.normalize();
    } else {
      node.removeAttribute('data-pdf-find-match');
      node.removeAttribute('data-pdf-find-active');
    }
  });
  if (!match || match.pageNumber !== pageNumber) return;
  for (const range of match.textRanges) {
    const textDiv = textLayer.textDivs[range.itemIndex];
    const textNode = findHighlightTextNode(container, textDiv, range);
    if (!textNode) continue;
    let matchNode = textNode;
    if (range.end < textNode.length) textNode.splitText(range.end);
    if (range.start > 0) matchNode = textNode.splitText(range.start);
    const mark = document.createElement('mark');
    mark.setAttribute('data-pdf-find-match', 'true');
    mark.setAttribute('data-pdf-find-active', 'true');
    textDiv.replaceChild(mark, matchNode);
    mark.appendChild(matchNode);
  }
};

function visibleFindState(current: boolean, visibleFindOpen: boolean, matches: any[], limited: boolean, status: string, index: number) {
  const visibleFindMatches = current ? matches : [];
  return {
    visibleFindMatches,
    visibleFindLimited: current && limited,
    visibleFindStatus: current ? status : '',
    activeFindMatch: visibleFindOpen ? visibleFindMatches[index] || null : null
  };
}

export default function PdfCanvasPreview({ url, scopeKey = '', onPasswordRequired = undefined }: any) {
  const [documentState, setDocumentState] = useState<any>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [hostSize, setHostSize] = useState({ width: 0, height: 0 });
  const canvasRef = useRef(null);
  const viewportRef = useRef(null);
  const renderTaskRef = useRef<any>(null);
  const textLayerRef = useRef<any>(null);
  const textLayerContainerRef = useRef(null);
  const documentRef = useRef<any>(null);
  const generationRef = useRef(0);
  const [pageTextAvailable, setPageTextAvailable] = useState(false);
  const [pageTextTruncated, setPageTextTruncated] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findStateScope, setFindStateScope] = useState('');
  const [findQuery, setFindQuery] = useState('');
  const [findStatus, setFindStatus] = useState('');
  const [findMatches, setFindMatches] = useState<any>([]);
  const [findMatchIndex, setFindMatchIndex] = useState(-1);
  const findInputRef = useRef<any>(null);
  const findFocusOriginRef = useRef<any>(null);
  const findScopeRef = useRef('');
  const findGenerationRef = useRef(0);
  const findAbortRef = useRef<any>(null);
  const findIndexRef = useRef<any>(null);
  const activeFindMatchRef = useRef(null);
  const [findLimited, setFindLimited] = useState(false);

  const currentFindScope = `${scopeKey}\u0000${url}`;
  const findStateIsCurrent = findStateScope === currentFindScope;
  const visibleFindOpen = findOpen && findStateIsCurrent;
  const { visibleFindMatches, visibleFindLimited, visibleFindStatus, activeFindMatch } =
    visibleFindState(findStateIsCurrent, visibleFindOpen, findMatches, findLimited, findStatus, findMatchIndex);

  useLayoutEffect(() => {
    findScopeRef.current = currentFindScope;
    findFocusOriginRef.current = null;
  }, [currentFindScope]);

  const openFind = useCallback(() => {
    if (!visibleFindOpen) {
      const root: any = viewportRef.current;
      const dialog = root?.closest('[role="dialog"]') || null;
      const active = document.activeElement;
      findFocusOriginRef.current = {
        element: dialog?.contains(active) ? active : root,
        dialog,
        scope: currentFindScope
      };
    }
    if (!findStateIsCurrent) {
      setFindStateScope(currentFindScope);
      setFindQuery('');
      setFindStatus('');
      setFindMatches([]);
      setFindMatchIndex(-1);
      setFindLimited(false);
    }
    setFindOpen(true);
  }, [currentFindScope, findStateIsCurrent, visibleFindOpen]);

  const closeFind = useCallback(() => {
    const focusOrigin: any = findFocusOriginRef.current;
    findFocusOriginRef.current = null;
    findAbortRef.current?.abort();
    findAbortRef.current = null;
    findGenerationRef.current += 1;
    setFindOpen(false);
    setFindQuery('');
    setFindStatus('');
    setFindMatches([]);
    setFindMatchIndex(-1);
    setFindLimited(false);
    if (focusOrigin) {
      window.requestAnimationFrame(() => {
        if (findScopeRef.current !== focusOrigin.scope) return;
        const dialog = focusOrigin.dialog;
        if (dialog && (!dialog.isConnected || !dialog.contains(viewportRef.current))) return;
        const origin = focusOrigin.element;
        if (origin?.isConnected && (!dialog || dialog.contains(origin))) {
          origin.focus({ preventScroll: true });
          return;
        }
        const root: any = viewportRef.current;
        if (root?.isConnected && (!dialog || dialog.contains(root))) {
          root.focus({ preventScroll: true });
          return;
        }
        if (dialog?.isConnected) dialog.focus({ preventScroll: true });
      });
    }
  }, []);

  useEffect(() => {
    if (!visibleFindOpen) return undefined;
    findInputRef.current?.focus();
    return undefined;
  }, [visibleFindOpen]);

  useEffect(() => {
    const onKeyDown = (event: any) => {
      const root: any = viewportRef.current;
      const dialog = root?.closest('[role="dialog"]');
      if (!dialog?.contains(document.activeElement)) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        event.stopPropagation();
        openFind();
        return;
      }
      if (event.key === 'Escape' && visibleFindOpen) {
        event.preventDefault();
        event.stopPropagation();
        closeFind();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [closeFind, openFind, visibleFindOpen]);

  useEffect(() => {
    activeFindMatchRef.current = activeFindMatch;
  }, [activeFindMatch]);

  useEffect(() => {
    const container = textLayerContainerRef.current;
    const textLayer = textLayerRef.current;
    applyFindHighlight(container, textLayer, activeFindMatch, pageNumber);
  }, [activeFindMatch, pageNumber, pageTextAvailable]);

  useEffect(() => () => {
    findAbortRef.current?.abort();
    findGenerationRef.current += 1;
    findIndexRef.current = null;
  }, [scopeKey, url]);

  useEffect(() => {
    if (findOpen) return;
    findAbortRef.current?.abort();
    findAbortRef.current = null;
    findGenerationRef.current += 1;
    findIndexRef.current = null;
  }, [findOpen]);

  const resetFindResults = (status: string) => {
    setFindMatches([]);
    setFindMatchIndex(-1);
    setFindStatus(status);
    setFindLimited(false);
  };
  const advanceFindMatch = (query: string, advance: boolean) => {
    if (!advance || !visibleFindMatches.length || query !== findQuery.trim()) return false;
    const nextIndex = (findMatchIndex + 1) % visibleFindMatches.length;
    setFindMatchIndex(nextIndex);
    setPageNumber(visibleFindMatches[nextIndex].pageNumber);
    return true;
  };

  const runFind = async (requestedQuery: any, advance = false) => {
    const query = requestedQuery.trim().slice(0, MAX_FIND_QUERY_CHARS);
    if (!query || advanceFindMatch(query, advance)) {
      if (!query) resetFindResults('Enter text to find.');
      return;
    }
    const pdfDocument: any = documentRef.current;
    if (!pdfDocument) return;
    findAbortRef.current?.abort();
    const controller = new AbortController();
    findAbortRef.current = controller;
    const generation = ++findGenerationRef.current;
    resetFindResults('Searching pages…');
    const isCurrent = () => generation === findGenerationRef.current;
    const searchIndex = (pages: any[], wasLimited: boolean) => {
      const matches: any[] = [];
      let limited = wasLimited;
      for (const entry of pages) {
        matches.push(...findPageMatches(entry, query, MAX_FIND_RESULTS - matches.length));
        if (matches.length >= MAX_FIND_RESULTS) {
          limited = true;
          break;
        }
      }
      return { matches, limited };
    };
    const showResults = (matches: any[], limited: boolean) => {
      setFindMatches(matches);
      setFindMatchIndex(matches.length ? 0 : -1);
      setFindLimited(limited);
      setFindStatus(matches.length
        ? `${matches.length}${limited ? '+' : ''} ${matches.length === 1 ? 'match' : 'matches'}`
        : `No matches${limited ? ' in the scanned part of this PDF' : ''}.`);
      if (matches.length) setPageNumber(matches[0].pageNumber);
    };
    const scanPages = async () => {
      const pageEntries: any[] = [];
      let limited = false;
      let totalChars = 0;
      let totalItems = 0;
      const scanPageLimit = Math.min(pdfDocument.numPages, MAX_FIND_PAGES);
      const progressStep = scanPageLimit <= 20 ? 1 : 5;
      for (let number = 1; number <= pdfDocument.numPages; number += 1) {
        if (!isCurrent()) return;
        if (number > MAX_FIND_PAGES || totalChars >= MAX_FIND_DOCUMENT_CHARS || totalItems >= MAX_FIND_DOCUMENT_ITEMS) {
          limited = true;
          break;
        }
        if (number === 1 || number % progressStep === 0 || number === scanPageLimit) {
          setFindStatus(`Searching page ${number} of ${scanPageLimit}…`);
        }
        const page = await pdfDocument.getPage(number);
        if (!isCurrent() || controller.signal.aborted) {
          page.cleanup();
          return;
        }
        try {
          const remainingChars = Math.min(MAX_TEXT_LAYER_CHARS, MAX_FIND_DOCUMENT_CHARS - totalChars);
          const remainingItems = Math.min(MAX_TEXT_LAYER_ITEMS, MAX_FIND_DOCUMENT_ITEMS - totalItems);
          const entry: any = await readPageText(page, remainingChars, remainingItems, controller.signal);
          limited = entry.truncated;
          entry.pageNumber = number;
          pageEntries.push(entry);
          totalChars += entry.characterCount;
          totalItems += entry.itemCount;
          if (limited) break;
        } finally {
          page.cleanup();
        }
        if (number % 4 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      }
      if (!isCurrent()) return;
      findIndexRef.current = { pdfDocument, pages: pageEntries, limited };
      return findIndexRef.current;
    };
    const getCachedIndex = () => {
      const index = findIndexRef.current;
      return index?.pdfDocument === pdfDocument && index.pages ? index : null;
    };
    const reportFindError = () => {
      if (isCurrent() && !controller.signal.aborted) setFindStatus('Search could not read this PDF.');
    };
    try {
      const cached = getCachedIndex();
      if (cached) setFindStatus('Searching indexed pages…');
      const index = cached || await scanPages();
      if (!index || !isCurrent()) return;
      const results = searchIndex(index.pages, Boolean(index.limited));
      if (!isCurrent()) return;
      showResults(results.matches, results.limited);
    } catch {
      reportFindError();
    } finally {
      if (findAbortRef.current === controller) findAbortRef.current = null;
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    const generation = ++generationRef.current;
    let loadingTask: ReturnType<typeof getDocument> | undefined;
    let worker: PDFWorker | undefined;
    documentRef.current = null;

    const isCurrent = () => !controller.signal.aborted && generationRef.current === generation;
    const dispose = () => {
      if (controller.signal.aborted) return;
      controller.abort();
      if (loadingTask) {
        // PDF.js leaves workers passed to getDocument under caller ownership.
        void loadingTask.destroy().catch(() => {}).finally(() => worker?.destroy());
      } else {
        worker?.destroy();
      }
    };
    const fetchPdf = async () => {
      const response = await fetch(url, {
        credentials: 'same-origin',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
        headers: { Accept: 'application/pdf' }
      });
      if (!response.ok) {
        const body = await response.json().catch((): any => null);
        if (response.status === 401 && body?.code === 'PUBLIC_LINK_PASSWORD_REQUIRED') {
          if (isCurrent()) onPasswordRequired?.();
          dispose();
          return null;
        }
        throw new Error(body?.error || 'This PDF is not available.');
      }
      if (response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/pdf') {
        throw new Error('This file is not a verified PDF. Download it to open it.');
      }
      const bytes = await readBoundedBody(response, controller.signal);
      if (bytes.length < 5 || new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') {
        throw new Error('This file is not a verified PDF. Download it to open it.');
      }
      return bytes;
    };
    const load = async () => {
      // Let Strict Mode clean up its first effect before starting any work.
      await Promise.resolve();
      if (!isCurrent()) return;
      worker = PDFWorker.create({});
      const [bytes] = await Promise.all([fetchPdf(), worker.promise]);
      if (!bytes || !isCurrent()) return;
      loadingTask = getDocument({
        data: bytes,
        worker,
        isEvalSupported: false,
        enableXfa: false,
        disableAutoFetch: true,
        maxImageSize: MAX_CANVAS_PIXELS,
        stopAtErrors: true
      });
      const pdfDocument = await loadingTask.promise;
      if (!isCurrent()) return;
      documentRef.current = pdfDocument;
      setDocumentState({ pdfDocument, numPages: pdfDocument.numPages });
      setLoading(false);
    };

    load().catch(errorValue => {
      if (isCurrent() && errorValue?.name !== 'AbortError') {
        setError(errorValue?.message || 'This PDF could not be previewed.');
        setLoading(false);
      }
      dispose();
    });

    return () => {
      generationRef.current += 1;
      renderTaskRef.current?.cancel?.();
      renderTaskRef.current = null;
      documentRef.current = null;
      dispose();
    };
  }, [onPasswordRequired, scopeKey, url]);

  useEffect(() => {
    const host: any = viewportRef.current;
    if (!host) return undefined;
    const updateSize = () => setHostSize({ width: host.clientWidth, height: host.clientHeight });
    updateSize();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateSize);
      return () => window.removeEventListener('resize', updateSize);
    }
    const observer = new ResizeObserver(updateSize);
    observer.observe(host);
    return () => observer.disconnect();
  }, [documentState]);

  useEffect(() => {
    const pdfDocument = documentState?.pdfDocument;
    const canvas: any = canvasRef.current;
    const viewportHost = viewportRef.current;
    const textLayerContainer: any = textLayerContainerRef.current;
    if (!pdfDocument || !canvas || !viewportHost || !textLayerContainer || hostSize.width <= 0 || hostSize.height <= 0) return undefined;
    let cancelled = false;
    renderTaskRef.current?.cancel?.();
    renderTaskRef.current = null;
    textLayerRef.current?.cancel?.();
    textLayerRef.current = null;
    textLayerContainer.replaceChildren();
    setPageTextAvailable(false);
    setPageTextTruncated(false);
    const render = async () => {
      const page = await pdfDocument.getPage(pageNumber);
      if (cancelled) { page.cleanup(); return; }
      try {
        const baseViewport = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 });
        if (!Number.isFinite(baseViewport.width) || !Number.isFinite(baseViewport.height)
            || baseViewport.width <= 0 || baseViewport.height <= 0) {
          throw new Error('This PDF page has invalid dimensions and cannot be previewed.');
        }
        const outputScale = Math.min(window.devicePixelRatio || 1, 1.25);
        const maxWidthScale = Math.max(0.1, (hostSize.width - 24) / baseViewport.width);
        const maxHeightScale = Math.max(0.1, (hostSize.height - 72) / baseViewport.height);
        const fitScale = Math.min(MAX_RENDER_SCALE, maxWidthScale, maxHeightScale);
        const maxPixelScale = Math.sqrt(MAX_CANVAS_PIXELS / (baseViewport.width * baseViewport.height * outputScale * outputScale));
        const maxAxisScale = Math.min(MAX_CANVAS_DIMENSION / (baseViewport.width * outputScale),
          MAX_CANVAS_DIMENSION / (baseViewport.height * outputScale));
        const scale = Math.min(MAX_RENDER_SCALE, fitScale * zoom, maxPixelScale, maxAxisScale);
        if (!Number.isFinite(scale) || scale <= 0) throw new Error('This PDF page is too large to preview.');
        const viewport = page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 });
        const backingWidth = Math.max(1, Math.floor(viewport.width * outputScale));
        const backingHeight = Math.max(1, Math.floor(viewport.height * outputScale));
        if (backingWidth > MAX_CANVAS_DIMENSION || backingHeight > MAX_CANVAS_DIMENSION
            || backingWidth * backingHeight > MAX_CANVAS_PIXELS) {
          throw new Error('This PDF page exceeds the preview size limit.');
        }
        canvas.width = backingWidth;
        canvas.height = backingHeight;
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        textLayerContainer.style.setProperty('--total-scale-factor', String(viewport.scale));
        textLayerContainer.style.setProperty('--scale-round-x', '1px');
        textLayerContainer.style.setProperty('--scale-round-y', '1px');
        let textLayerPromise = Promise.resolve();
        try {
          const boundedText = createBoundedTextContentStream(page.streamTextContent({ includeMarkedContent: true, disableNormalization: true }));
          const textLayer = new TextLayer({ textContentSource: boundedText.stream, container: textLayerContainer, viewport });
          textLayerRef.current = textLayer;
          textLayerPromise = textLayer.render().then(() => {
            if (!cancelled) {
              applyFindHighlight(textLayerContainer, textLayer, activeFindMatchRef.current, pageNumber);
              setPageTextAvailable(textLayer.textContentItemsStr.some(Boolean));
              setPageTextTruncated(boundedText.truncated);
            }
          }).catch(() => {
            if (!cancelled) {
              textLayerContainer.replaceChildren();
              setPageTextAvailable(false);
              setPageTextTruncated(false);
            }
          });
        } catch {
          textLayerContainer.replaceChildren();
        }
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error('This browser cannot draw the PDF preview.');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        const task = page.render({ canvasContext: context, viewport, transform: outputScale === 1 ? null : [outputScale, 0, 0, outputScale, 0, 0] });
        renderTaskRef.current = task;
        await Promise.all([task.promise, textLayerPromise]);
      } finally {
        page.cleanup();
      }
    };
    render().catch(errorValue => {
      if (!cancelled && errorValue?.name !== 'RenderingCancelledException') {
        setError(errorValue?.message || 'This PDF page could not be rendered.');
      }
    });
    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel?.();
      renderTaskRef.current = null;
      textLayerRef.current?.cancel?.();
      textLayerRef.current = null;
      textLayerContainer.replaceChildren();
      const context = canvas.getContext('2d');
      context?.clearRect(0, 0, canvas.width, canvas.height);
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [documentState, hostSize, pageNumber, rotation, zoom]);

  const renderFindForm = () => (
    visibleFindOpen && <form className="flex w-full max-w-xl shrink-0 items-center gap-2 rounded border bg-white p-2 text-sm text-heading"
      role="search" aria-label="Find in PDF" onSubmit={event => { event.preventDefault(); void runFind(findQuery, true); }}>
      <label className="sr-only" htmlFor="pdf-preview-find">Find in PDF</label>
      <input id="pdf-preview-find" ref={findInputRef} type="search" maxLength={MAX_FIND_QUERY_CHARS}
        className="min-w-0 flex-1 rounded border px-2 py-1" value={findQuery}
        onChange={event => {
          findAbortRef.current?.abort();
          findAbortRef.current = null;
          findGenerationRef.current += 1;
          setFindQuery(event.target.value);
          setFindMatches([]);
          setFindMatchIndex(-1);
          setFindStatus('');
          setFindLimited(false);
        }} placeholder="Find in PDF" />
      <button type="button" className="rounded border px-2 py-1" disabled={!visibleFindMatches.length}
        aria-label="Previous match" onClick={() => {
          const nextIndex = (findMatchIndex - 1 + visibleFindMatches.length) % visibleFindMatches.length;
          setFindMatchIndex(nextIndex);
          setPageNumber(visibleFindMatches[nextIndex].pageNumber);
        }}>Previous</button>
      <button type="submit" className="rounded border px-2 py-1">{visibleFindMatches.length ? 'Next' : 'Find'}</button>
      <button type="button" className="rounded border px-2 py-1" aria-label="Close PDF search" onClick={closeFind}>Close</button>
      <span className="max-w-48 text-xs" role="status" aria-live="polite">
        {visibleFindStatus}{visibleFindLimited ? ' Search stopped at a safety limit and may not include all matches.' : ''}
      </span>
      {visibleFindMatches.length > 0 && <span className="shrink-0 text-xs" aria-live="polite">Match {findMatchIndex + 1} of {visibleFindMatches.length}</span>}
    </form>
  );
  const renderTextLimitNotice = () => (
    (pageTextTruncated || visibleFindLimited) && <p role="status" className="text-xs text-body" aria-live="polite">
      {pageTextTruncated ? 'Only part of this PDF page is available as selectable text.' : ''}
      {visibleFindLimited ? ' PDF search was limited by a safety bound.' : ''}
    </p>
  );
  const useSelectableText = pageTextAvailable && !pageTextTruncated;

  if (loading) return <p role="status">Loading PDF…</p>;
  if (error) return <p role="alert" className="text-danger-text">{error}</p>;
  if (!documentState) return <p>This PDF cannot be previewed here. Download it to open it.</p>;

  return <div tabIndex={-1} className={`flex h-full min-h-0 w-full flex-col gap-3 overflow-auto ${zoom > 1 ? 'items-start' : 'items-center'}`} ref={viewportRef}>
    <div className="flex shrink-0 items-center gap-3 text-sm">
      <button type="button" className="rounded border px-2 py-1 disabled:opacity-50" disabled={pageNumber <= 1}
        aria-label="Previous PDF page"
        onClick={() => setPageNumber(value => Math.max(1, value - 1))}>Previous</button>
      <span aria-live="polite">Page {pageNumber} of {documentState.numPages}</span>
      <button type="button" className="rounded border px-2 py-1 disabled:opacity-50" disabled={pageNumber >= documentState.numPages}
        aria-label="Next PDF page"
        onClick={() => setPageNumber(value => Math.min(documentState.numPages, value + 1))}>Next</button>
    </div>
    <div role="toolbar" aria-label="PDF page controls" className="flex shrink-0 items-center gap-2 text-sm">
      <button type="button" className="rounded border px-2 py-1 disabled:opacity-50" aria-label="Zoom out"
        disabled={zoom <= MIN_ZOOM} onClick={() => setZoom(value => Math.max(MIN_ZOOM, Number((value / ZOOM_STEP).toFixed(3))))}>−</button>
      <span aria-live="polite" className="min-w-12 text-center">{Math.round(zoom * 100)}%</span>
      <button type="button" className="rounded border px-2 py-1 disabled:opacity-50" aria-label="Zoom in"
        disabled={zoom >= MAX_ZOOM} onClick={() => setZoom(value => Math.min(MAX_ZOOM, Number((value * ZOOM_STEP).toFixed(3))))}>+</button>
      <button type="button" className="rounded border px-2 py-1" aria-label="Fit PDF page" onClick={() => setZoom(1)}>Fit</button>
      <button type="button" className="rounded border px-2 py-1" aria-label="Rotate PDF page clockwise"
        onClick={() => setRotation(value => (value + 90) % 360)}>Rotate</button>
      <button type="button" className="rounded border px-2 py-1" aria-label="Find text in PDF"
        onClick={openFind}>Find</button>
    </div>
    {renderFindForm()}
    {renderTextLimitNotice()}
    <div className="pdf-preview-page" role="group" aria-label={`PDF page ${pageNumber} of ${documentState.numPages}`}>
      <canvas ref={canvasRef} className={`${zoom > 1 ? 'max-w-none' : 'max-w-full'} bg-white shadow`}
        aria-hidden={useSelectableText || undefined}
        role={useSelectableText ? undefined : 'img'}
        aria-label={useSelectableText ? undefined : `PDF page ${pageNumber} of ${documentState.numPages}`} />
      <div ref={textLayerContainerRef} className="pdf-preview-text-layer" aria-label={`Text on PDF page ${pageNumber}`} />
    </div>
  </div>;
}
