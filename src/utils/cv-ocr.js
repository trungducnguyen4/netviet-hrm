// ════════════════════════════════════════════════════════════════════════════
//  Client-side PDF.js Canvas Renderer + Tesseract.js OCR & Line-BBox Matcher
// ════════════════════════════════════════════════════════════════════════════

const PDFJS_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.min.mjs';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.worker.min.mjs';
const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';

let _pdfjsPromise = null;
let _tesseractPromise = null;

async function loadPdfJs() {
  if (!_pdfjsPromise) {
    _pdfjsPromise = import(PDFJS_URL).then((lib) => {
      if (lib?.GlobalWorkerOptions) {
        lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
      }
      return lib;
    });
  }
  return _pdfjsPromise;
}

async function loadTesseract() {
  if (window.Tesseract) return window.Tesseract;
  if (!_tesseractPromise) {
    _tesseractPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = TESSERACT_URL;
      s.async = true;
      s.onload = () => (window.Tesseract ? resolve(window.Tesseract) : reject(new Error('Tesseract.js không khởi tạo được')));
      s.onerror = () => reject(new Error('Không tải được thư viện Tesseract.js OCR'));
      document.head.appendChild(s);
    });
  }
  return _tesseractPromise;
}

/**
 * Renders PDF pages as <canvas> elements inside `container` (so overlays stay
 * strictly anchored to each page when scrolling) and extracts native text lines
 * if the PDF has an embedded text layer.
 */
export async function renderPdfToCanvasPages(container, cvUrl, { maxPages = 3, scale = 1.45 } = {}) {
  const pdfjs = await loadPdfJs();
  const loadingTask = pdfjs.getDocument({ url: cvUrl, withCredentials: false });
  const pdf = await loadingTask.promise;
  const numPages = Math.min(pdf.numPages || 1, maxPages);

  container.innerHTML = '';
  const canvases = [];
  const nativeLines = [];

  for (let p = 1; p <= numPages; p++) {
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale });

    const pageWrap = document.createElement('div');
    pageWrap.className = 'nv-cv-page';
    pageWrap.dataset.page = String(p);

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    canvas.style.width = '100%';
    canvas.style.height = 'auto';
    canvas.style.display = 'block';

    const ctx = canvas.getContext('2d');
    await page.render({ canvasContext: ctx, viewport }).promise;

    pageWrap.appendChild(canvas);
    container.appendChild(pageWrap);
    canvases.push({ page: p, canvas, pageWrap });

    // Extract native PDF text lines + normalized 0..1000 bbox
    try {
      const textContent = await page.getTextContent();
      const rawItems = (textContent?.items || []).filter(it => String(it.str || '').trim());
      const rows = [];
      for (const it of rawItems) {
        const tx = pdfjs.Util.transform(viewport.transform, it.transform);
        const x = tx[4];
        const y = tx[5];
        const h = Math.max(8, Math.hypot(tx[2], tx[3]) || (it.height * scale) || 12);
        const w = Math.max(6, (it.width || 0) * scale);
        const ymin = Math.max(0, Math.min(1000, Math.round(((y - h) / viewport.height) * 1000)));
        const ymax = Math.max(ymin + 6, Math.min(1000, Math.round(((y + 2) / viewport.height) * 1000)));
        const xmin = Math.max(0, Math.min(1000, Math.round((x / viewport.width) * 1000)));
        const xmax = Math.max(xmin + 8, Math.min(1000, Math.round(((x + w) / viewport.width) * 1000)));

        const existing = rows.find(r => Math.abs(r.ymin - ymin) <= 14);
        if (existing) {
          existing.text = `${existing.text} ${it.str}`.replace(/\s+/g, ' ').trim();
          existing.xmin = Math.min(existing.xmin, xmin);
          existing.xmax = Math.max(existing.xmax, xmax);
          existing.ymin = Math.min(existing.ymin, ymin);
          existing.ymax = Math.max(existing.ymax, ymax);
        } else {
          rows.push({ page: p, text: String(it.str).trim(), ymin, xmin, ymax, xmax });
        }
      }
      for (const r of rows) {
        if (r.text.length >= 2) {
          nativeLines.push({ page: r.page, text: r.text, bbox: [r.ymin, r.xmin, r.ymax, r.xmax] });
        }
      }
    } catch (_) {}
  }

  return { numPages, canvases, nativeLines };
}

/**
 * Runs Tesseract.js OCR on a list of image sources (HTMLCanvasElement or image URL)
 * and returns { fullText, lines: [{ page, text, bbox: [ymin, xmin, ymax, xmax] }] }.
 */
export async function runTesseractOcr(sources = [], onProgress = null) {
  const Tesseract = await loadTesseract();
  const lines = [];
  const textParts = [];

  for (let i = 0; i < sources.length; i++) {
    const src = sources[i];
    const pageNum = src.page || (i + 1);
    onProgress?.(`Đang OCR trang ${pageNum}/${sources.length}...`);

    const result = await Tesseract.recognize(src.source, 'eng+vie', {
      logger: (m) => {
        if (m?.status === 'recognizing text' && typeof m.progress === 'number') {
          onProgress?.(`Đang OCR trang ${pageNum}/${sources.length} (${Math.round(m.progress * 100)}%)...`);
        }
      },
    });

    const data = result?.data || {};
    const imgW = src.width || data.blocks?.[0]?.bbox?.x1 || 1000;
    const imgH = src.height || data.blocks?.[0]?.bbox?.y1 || 1000;
    const rawLines = Array.isArray(data.lines) ? data.lines : [];

    for (const ln of rawLines) {
      const txt = String(ln?.text || '').replace(/\s+/g, ' ').trim();
      if (txt.length < 2) continue;
      const b = ln.bbox || {};
      const ymin = Math.max(0, Math.min(1000, Math.round(((b.y0 || 0) / imgH) * 1000)));
      const xmin = Math.max(0, Math.min(1000, Math.round(((b.x0 || 0) / imgW) * 1000)));
      const ymax = Math.max(ymin + 8, Math.min(1000, Math.round(((b.y1 || 0) / imgH) * 1000)));
      const xmax = Math.max(xmin + 10, Math.min(1000, Math.round(((b.x1 || 0) / imgW) * 1000)));
      lines.push({ page: pageNum, text: txt, bbox: [ymin, xmin, ymax, xmax] });
    }
    if (data.text) textParts.push(String(data.text).trim());
  }

  return {
    fullText: textParts.join('\n\n').trim(),
    lines,
  };
}

function normalizeForMatch(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Matches AI evidence highlights against real OCR/PDF lines so each highlight
 * snaps to the exact line bounding box on the rendered CV page.
 */
export function matchEvidenceToOcrLines(evidenceHighlights = [], ocrLines = []) {
  if (!Array.isArray(evidenceHighlights) || !evidenceHighlights.length) return [];
  if (!Array.isArray(ocrLines) || !ocrLines.length) return evidenceHighlights;

  const normLines = ocrLines.map((ln, idx) => ({
    ...ln,
    idx,
    norm: normalizeForMatch(ln.text),
    tokens: new Set(normalizeForMatch(ln.text).split(' ').filter(w => w.length >= 2)),
  }));

  const usedLineIndices = new Set();

  return evidenceHighlights.map((ev) => {
    const query = normalizeForMatch(`${ev.quote || ''} ${ev.criterion || ''}`);
    const qTokens = query.split(' ').filter(w => w.length >= 2);
    if (!qTokens.length) return { ...ev, page: ev.page || 1 };

    let best = null;
    let bestScore = 0;

    for (const ln of normLines) {
      if (!ln.norm) continue;
      let score = 0;
      const quoteNorm = normalizeForMatch(ev.quote || '');
      if (quoteNorm.length >= 6 && (ln.norm.includes(quoteNorm) || quoteNorm.includes(ln.norm))) {
        score += 10;
      }
      for (const tok of qTokens) {
        if (ln.tokens.has(tok)) score += 2;
        else if (tok.length >= 4 && ln.norm.includes(tok)) score += 1;
      }
      if (usedLineIndices.has(ln.idx)) score *= 0.4;
      if (score > bestScore) {
        bestScore = score;
        best = ln;
      }
    }

    if (best && bestScore >= 2) {
      usedLineIndices.add(best.idx);
      return {
        ...ev,
        page: best.page || 1,
        bbox: best.bbox,
        matched_ocr: true,
      };
    }
    return { ...ev, page: ev.page || 1 };
  });
}
