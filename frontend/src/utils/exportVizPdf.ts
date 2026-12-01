/**
 * Capture each visualization chart as it appears on screen and put it on its
 * own landscape A4 page in a downloadable PDF.
 */

import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';

const PAGE_MARGIN_MM = 8;

/** Fit an image into a page box; returns draw size and top-left in mm. */
export function fitImageToPage(
  imgW: number,
  imgH: number,
  pageW: number,
  pageH: number,
  marginMm: number = PAGE_MARGIN_MM,
): { w: number; h: number; x: number; y: number } {
  const availW = Math.max(1, pageW - 2 * marginMm);
  const availH = Math.max(1, pageH - 2 * marginMm);
  if (imgW <= 0 || imgH <= 0) {
    return { w: availW, h: availH, x: marginMm, y: marginMm };
  }
  const scale = Math.min(availW / imgW, availH / imgH);
  const w = imgW * scale;
  const h = imgH * scale;
  return {
    w,
    h,
    x: marginMm + (availW - w) / 2,
    y: marginMm,
  };
}

function cssBackground(el: HTMLElement): string {
  const fromVar = getComputedStyle(document.documentElement)
    .getPropertyValue('--bg-inset')
    .trim();
  if (fromVar) return fromVar;
  const bg = getComputedStyle(el).backgroundColor;
  return bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent' ? bg : '#ffffff';
}

function skipPrintChrome(node: HTMLElement): boolean {
  if (node.classList?.contains('chart-resize-handle')) return false;
  if (node.classList?.contains('chart-share')) return false;
  return true;
}

async function captureChart(el: HTMLElement): Promise<{ dataUrl: string; width: number; height: number }> {
  // Prefer the chart card itself (title + legend + plot), not empty wrapper padding.
  const target = (el.firstElementChild as HTMLElement | null) ?? el;
  const width = Math.max(1, Math.round(target.offsetWidth));
  const height = Math.max(1, Math.round(target.offsetHeight));
  const dataUrl = await toPng(target, {
    width,
    height,
    pixelRatio: Math.min(2, window.devicePixelRatio || 1),
    backgroundColor: cssBackground(target),
    cacheBust: true,
    filter: skipPrintChrome,
    style: {
      // Freeze scrollport size so the bitmap matches the on-screen card.
      width: `${width}px`,
      height: `${height}px`,
      margin: '0',
      transform: 'none',
    },
  });
  return { dataUrl, width, height };
}

function imageNaturalSize(dataUrl: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth || img.width, h: img.naturalHeight || img.height });
    img.onerror = () => reject(new Error('Failed to decode chart image'));
    img.src = dataUrl;
  });
}

/**
 * Build a landscape PDF with one page per `[data-viz-chart]` and trigger download.
 * @returns number of pages written
 */
export async function exportVizChartsPdf(
  root: ParentNode = document,
  fileName = 'visualization.pdf',
): Promise<number> {
  // Skip folded charts (header only — no plot root).
  const nodes = Array.from(root.querySelectorAll<HTMLElement>('[data-viz-chart]'))
    .filter(el => el.querySelector('[data-chart-root]'));
  if (nodes.length === 0) return 0;

  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();

  for (let i = 0; i < nodes.length; i++) {
    const { dataUrl, width, height } = await captureChart(nodes[i]!);
    // Prefer decoded pixel size (includes pixelRatio) for correct aspect.
    let imgW = width;
    let imgH = height;
    try {
      const nat = await imageNaturalSize(dataUrl);
      imgW = nat.w;
      imgH = nat.h;
    } catch {
      /* keep layout size */
    }
    const box = fitImageToPage(imgW, imgH, pageW, pageH);
    if (i > 0) pdf.addPage();
    pdf.addImage(dataUrl, 'PNG', box.x, box.y, box.w, box.h);
  }

  pdf.save(fileName);
  return nodes.length;
}
