import { textRuns } from './richText.ts';
import { fontStyle } from '../fonts/fontTypes.ts';
import type { EditorFontBytes } from '../fonts/fontTypes';
import {
  PDFPage,
  degrees,
  rgb,
  moveTo,
  lineTo,
  closePath,
  fill,
  setFillingRgbColor,
  pushGraphicsState,
  popGraphicsState,
} from 'pdf-lib';
import { validArea } from './areaOverlays.ts';
import fontkit from '@pdf-lib/fontkit';
import { validTextOverlay } from './textOverlays.ts';
import type { PDFDocument, PDFImage } from 'pdf-lib';

import { emptyEdits, getPageOrder } from './pagePlan.ts';
import type { PageEdits } from './pagePlan';
export type { PageEdits } from './pagePlan';

export async function applyPageEdits(
  document: PDFDocument,
  edits: PageEdits = emptyEdits,
  fontBytes?: EditorFontBytes,
): Promise<number[]> {
  const count = document.getPageCount();
  const validIndex = (index: number) =>
    Number.isInteger(index) && index >= 0 && index < count;
  if (edits.deleted.some((index) => !validIndex(index)))
    throw new Error('Invalid deleted page.');
  for (const [key, base] of Object.entries(edits.redactions ?? {})) {
    const index = Number(key);
    if (!validIndex(index) || !validArea(base) || !base.image)
      throw new Error('Invalid redacted page.');
    const original = document.getPage(index),
      replacement = PDFPage.create(document);
    for (const [get, set] of [
      ['getMediaBox', 'setMediaBox'],
      ['getCropBox', 'setCropBox'],
      ['getBleedBox', 'setBleedBox'],
      ['getTrimBox', 'setTrimBox'],
      ['getArtBox', 'setArtBox'],
    ] as const) {
      const box = original[get]();
      replacement[set](box.x, box.y, box.width, box.height);
    }
    replacement.setRotation(original.getRotation());
    const image = await document.embedPng(await base.image.arrayBuffer());
    if (image.width * image.height > 20_000_000)
      throw new Error('Redacted page exceeds 20 megapixels.');
    replacement.drawImage(image, {
      x: base.x,
      y: base.y,
      width: base.width,
      height: base.height,
      rotate: degrees(base.rotation),
    });
    document.removePage(index);
    document.insertPage(index, replacement);
  }
  if (
    edits.texts &&
    Object.values(edits.texts).some((texts) => texts.some((text) => text.text))
  ) {
    if (!fontBytes)
      throw new Error('The local Liberation Sans font is required.');
    document.registerFontkit(fontkit);
    const variants =
      fontBytes instanceof Uint8Array ? { regular: fontBytes } : fontBytes;
    const fonts = new Map<
      string,
      Awaited<ReturnType<PDFDocument['embedFont']>>
    >();
    for (const [style, bytes] of Object.entries(variants))
      fonts.set(style, await document.embedFont(bytes, { subset: true }));
    for (const [key, overlays] of Object.entries(edits.texts)) {
      if (!validIndex(Number(key))) throw new Error('Invalid text page.');
      for (const overlay of overlays) {
        if (!validTextOverlay(overlay))
          throw new Error('Invalid or unsupported text overlay.');
        if (!overlay.text) continue;
        const runs = textRuns(overlay, (value, style) => {
          const font = fonts.get(fontStyle(style));
          if (!font) throw new Error('The local font style is missing.');
          return font.widthOfTextAtSize(value, style.size);
        });
        const angle = ((overlay.rotation ?? 0) * Math.PI) / 180;
        const page = document.getPage(Number(key));
        for (const run of runs) {
          const font = fonts.get(fontStyle(run.style));
          if (!font) throw new Error('The local font style is missing.');
          const hex = Number.parseInt(run.style.color.slice(1), 16);
          const color = rgb(
            (hex >> 16) / 255,
            ((hex >> 8) & 255) / 255,
            (hex & 255) / 255,
          );
          const x =
            overlay.x + Math.cos(angle) * run.x + Math.sin(angle) * run.y;
          const y =
            overlay.y + Math.sin(angle) * run.x - Math.cos(angle) * run.y;
          if (run.style.underline && run.text) {
            const offset = run.style.size * 0.12,
              width = font.widthOfTextAtSize(run.text, run.style.size);
            page.drawLine({
              start: {
                x: x + Math.sin(angle) * offset,
                y: y - Math.cos(angle) * offset,
              },
              end: {
                x: x + Math.sin(angle) * offset + Math.cos(angle) * width,
                y: y - Math.cos(angle) * offset + Math.sin(angle) * width,
              },
              thickness: Math.max(0.5, run.style.size / 16),
              color,
            });
          }
          page.drawText(run.text, {
            x,
            y,
            size: run.style.size,
            rotate: degrees(overlay.rotation ?? 0),
            font,
            color,
          });
        }
      }
    }
  }
  const images = new Map<Blob, PDFImage>();
  for (const [key, areas] of Object.entries(edits.areas ?? {})) {
    if (!validIndex(Number(key))) throw new Error('Invalid visual edit page.');
    const page = document.getPage(Number(key));
    for (const area of areas) {
      if (!validArea(area)) throw new Error('Invalid visual area edit.');
      if (area.image) {
        let image = images.get(area.image);
        if (!image) {
          image = await document.embedPng(await area.image.arrayBuffer());
          images.set(area.image, image);
        }
        if (image.width * image.height > 20_000_000)
          throw new Error('Selection exceeds 20 megapixels.');
        page.drawImage(image, {
          x: area.x,
          y: area.y,
          width: area.width,
          height: area.height,
          rotate: degrees(area.rotation),
        });
      } else {
        const hex = Number.parseInt(area.color.slice(1), 16);
        page.pushOperators(
          pushGraphicsState(),
          setFillingRgbColor(
            (hex >> 16) / 255,
            ((hex >> 8) & 255) / 255,
            (hex & 255) / 255,
          ),
          moveTo(area.points[0].x, area.points[0].y),
          ...area.points.slice(1).map((p) => lineTo(p.x, p.y)),
          closePath(),
          fill(),
          popGraphicsState(),
        );
      }
    }
  }
  for (const [key, angle] of Object.entries(edits.rotations)) {
    const index = Number(key);
    if (!validIndex(index) || ![0, 90, 180, 270].includes(angle))
      throw new Error('Invalid page rotation.');
    const page = document.getPage(index);
    page.setRotation(degrees((page.getRotation().angle + angle) % 360));
  }
  const retained = getPageOrder(count, edits);
  if (!retained.length) throw new Error('Keep at least one page in the PDF.');
  return retained;
}
