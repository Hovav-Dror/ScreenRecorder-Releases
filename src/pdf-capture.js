import { MAX_CAPTURE_SIDE, MAX_CAPTURE_PIXELS, MAX_FILE_BYTES } from './geometry.js';

const PAGE_GAP = 8;
const MAX_PAGES = 60;

export async function renderPdf(blob, progress) {
  if (typeof Promise.withResolvers !== 'function') throw new Error('PDF capture requires Chrome 125 or later, or a current version of Brave.');
  if (blob.size > MAX_FILE_BYTES) throw new Error('Choose a PDF no larger than 32 MB.');
  const { getDocument, GlobalWorkerOptions } = await import('./vendor/pdfjs/pdf.min.mjs');
  const assets = chrome.runtime.getURL('src/vendor/pdfjs/');
  GlobalWorkerOptions.workerSrc = assets + 'pdf.worker.min.mjs';
  const task = getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    cMapUrl: assets + 'cmaps/',
    standardFontDataUrl: assets + 'standard_fonts/',
    wasmUrl: assets + 'wasm/',
    useWasm: false,
    disableWorkerRendering: true,
    stopAtErrors: true,
    canvasMaxAreaInBytes: MAX_CAPTURE_PIXELS * 4,
  });
  const output = document.createElement('canvas');
  const sheet = document.createElement('canvas');
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES) throw new Error('A single image can contain up to 60 PDF pages.');
    const pages = [];
    const sizes = [];
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      pages.push(page);
      sizes.push(page.getViewport({ scale: 1 }));
    }
    const width = Math.max(...sizes.map(size => size.width));
    const height = sizes.reduce((sum, size) => sum + size.height, PAGE_GAP * (pages.length - 1));
    const scale = Math.min(2, MAX_CAPTURE_SIDE / Math.max(width, height), Math.sqrt(MAX_CAPTURE_PIXELS / (width * height)));
    const gap = Math.floor(PAGE_GAP * scale);
    output.width = Math.floor(width * scale);
    output.height = sizes.reduce((sum, size) => sum + Math.floor(size.height * scale), gap * (pages.length - 1));
    if (!output.width || !output.height || sizes.some(size => Math.min(size.width, size.height) * scale < 1)) {
      throw new Error('The PDF pages cannot fit in one image.');
    }
    const context = output.getContext('2d');
    context.fillStyle = '#e5e7eb';
    context.fillRect(0, 0, output.width, output.height);
    let top = 0;
    for (const [index, page] of pages.entries()) {
      progress(index + 1, pages.length);
      const viewport = page.getViewport({ scale });
      sheet.width = Math.floor(sizes[index].width * scale);
      sheet.height = Math.floor(sizes[index].height * scale);
      await page.render({
        canvas: sheet,
        viewport,
        transform: [sheet.width / viewport.width, 0, 0, sheet.height / viewport.height, 0, 0],
      }).promise;
      context.drawImage(sheet, Math.floor((output.width - sheet.width) / 2), top);
      top += sheet.height + gap;
      page.cleanup();
    }
    return await createImageBitmap(output);
  } catch (error) {
    if (error.name === 'PasswordException') throw new Error('Unlock the PDF before opening it in ScreenRecorder.');
    throw error;
  } finally {
    output.width = output.height = sheet.width = sheet.height = 0;
    await task.destroy();
  }
}
