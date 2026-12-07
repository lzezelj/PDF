/// <reference lib="webworker" />
import { PDFDocument } from 'pdf-lib';
import type { ImageRequest, ImageResponse } from '../images/imageTask';
import { redactPixels } from '../images/redactPixels';
import { paintAreas } from '../images/paintAreas';
import { paintText } from '../images/paintText';
import { ensureEditorFont } from '../fonts/editorFont';

const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = async (event: MessageEvent<ImageRequest>) => {
  let bitmap: ImageBitmap | undefined;
  try {
    const request = event.data;
    if (request.action === 'redact') {
      bitmap = request.bitmap;
      if (
        !bitmap.width ||
        !bitmap.height ||
        bitmap.width * bitmap.height > 20_000_000
      )
        throw new Error('Redaction exceeds the 20 megapixel processing limit.');
      const bytes = await redactPixels(bitmap, request.points, request.color);
      scope.postMessage({ ok: true, bytes } satisfies ImageResponse, [bytes]);
      return;
    }
    bitmap =
      request.action === 'encode' && request.bitmap
        ? request.bitmap
        : await createImageBitmap(request.file!);
    if (
      !bitmap.width ||
      !bitmap.height ||
      bitmap.width * bitmap.height > 20_000_000
    )
      throw new Error(
        'This image exceeds the 20 megapixel processing limit. Use a smaller image.',
      );
    const rotation = request.action === 'encode' ? request.rotation : 0;
    const swapped = rotation % 180 !== 0;
    const canvas = new OffscreenCanvas(
      swapped ? bitmap.height : bitmap.width,
      swapped ? bitmap.width : bitmap.height,
    );
    const context = canvas.getContext('2d');
    if (!context)
      throw new Error('Image processing is unavailable in this browser.');
    if (request.action === 'encode' && request.format === 'jpg') {
      context.fillStyle = request.background;
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate((rotation * Math.PI) / 180);
    // A redacted export must never draw original pixels underneath the rebuilt base.
    if (request.action !== 'encode' || !request.redaction)
      context.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
    if (
      request.action === 'encode' &&
      (request.texts?.length || request.areas?.length || request.redaction)
    ) {
      if (request.texts?.some((text) => text.text))
        await ensureEditorFont(request.fontBytes);
      context.translate(-bitmap.width / 2, bitmap.height / 2);
      context.scale(1, -1);
      if (request.redaction) await paintAreas(context, [request.redaction]);
      paintText(context, request.texts ?? []);
      await paintAreas(context, request.areas ?? []);
    }
    const blob = await canvas.convertToBlob({
      type:
        request.action === 'encode' && request.format === 'jpg'
          ? 'image/jpeg'
          : 'image/png',
      quality: 0.92,
    });
    let bytes = await blob.arrayBuffer();
    if (request.action === 'import') {
      const pdf = await PDFDocument.create();
      const image = await pdf.embedPng(bytes);
      // One image pixel per PDF point; image-to-image exports use the original.
      const page = pdf.addPage([image.width, image.height]);
      page.drawImage(image, {
        x: 0,
        y: 0,
        width: image.width,
        height: image.height,
      });
      bytes = (await pdf.save()).slice().buffer as ArrayBuffer;
    }
    const response: ImageResponse = { ok: true, bytes };
    scope.postMessage(response, [bytes]);
  } catch (error) {
    const response: ImageResponse = {
      ok: false,
      error:
        error instanceof Error && error.message.includes('20 megapixel')
          ? error.message
          : 'This image is unreadable or cannot be processed. Try a smaller JPG or PNG.',
    };
    scope.postMessage(response);
  } finally {
    bitmap?.close();
  }
};
