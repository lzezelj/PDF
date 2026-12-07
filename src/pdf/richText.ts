import type { TextOverlay, TextSpan, TextStyle } from './pagePlan';
const keys = ['size', 'color', 'bold', 'italic', 'underline'] as const;
export function styleAt(text: TextOverlay, index: number): TextStyle {
  const span = text.spans?.find(
    (span) => span.start <= index && index < span.end,
  );
  return {
    size: text.size,
    color: text.color,
    bold: !!text.bold,
    italic: !!text.italic,
    underline: !!text.underline,
    ...span?.style,
  };
}
function compact(styles: TextStyle[]): TextSpan[] {
  const spans: TextSpan[] = [];
  for (let index = 0; index < styles.length; index++) {
    const style = styles[index],
      last = spans.at(-1);
    if (last && keys.every((key) => last.style[key] === style[key]))
      last.end = index + 1;
    else spans.push({ start: index, end: index + 1, style });
  }
  return spans;
}
export function formatRange(
  text: TextOverlay,
  start: number,
  end: number,
  patch: Partial<TextStyle>,
): TextOverlay {
  const styles = Array.from({ length: text.text.length }, (_, i) => ({
    ...styleAt(text, i),
    ...(i >= start && i < end ? patch : {}),
  }));
  return { ...text, spans: compact(styles) };
}
export function formatBox(
  text: TextOverlay,
  patch: Partial<TextStyle>,
): TextOverlay {
  return {
    ...text,
    ...patch,
    spans: text.spans?.map((span) => ({
      ...span,
      style: { ...span.style, ...patch },
    })),
  };
}
export function replaceText(text: TextOverlay, value: string): TextOverlay {
  value = value.slice(0, 1000);
  if (!text.spans?.length) return { ...text, text: value };
  let start = 0;
  while (
    start < text.text.length &&
    start < value.length &&
    text.text[start] === value[start]
  )
    start++;
  let end = text.text.length,
    nextEnd = value.length;
  while (
    end > start &&
    nextEnd > start &&
    text.text[end - 1] === value[nextEnd - 1]
  ) {
    end--;
    nextEnd--;
  }
  const inherited = styleAt(text, end > start ? start : Math.max(0, start - 1));
  const styles = Array.from({ length: value.length }, (_, i) =>
    i < start
      ? styleAt(text, i)
      : i < nextEnd
        ? inherited
        : styleAt(text, i - nextEnd + end),
  );
  return { ...text, text: value, spans: compact(styles) };
}
export type RichRun = { text: string; style: TextStyle; x: number; y: number };
export function layoutRichText(
  text: TextOverlay,
  measure: (value: string, style: TextStyle) => number,
): { runs: RichRun[]; height: number } {
  const limit = Math.max(1, (text.width ?? 120) - 2 * (text.padding ?? 0));
  type Glyph = { text: string; style: TextStyle };
  const lines: Glyph[][] = [];
  let line: Glyph[] = [];
  let offset = 0;
  function width(glyphs: Glyph[]) {
    return segments(glyphs).reduce(
      (sum, run) => sum + measure(run.text, run.style),
      0,
    );
  }
  function segments(glyphs: Glyph[]) {
    const runs: { text: string; style: TextStyle }[] = [];
    for (const glyph of glyphs) {
      const last = runs.at(-1);
      if (last && keys.every((key) => last.style[key] === glyph.style[key]))
        last.text += glyph.text;
      else runs.push({ ...glyph });
    }
    return runs;
  }
  for (const character of text.text) {
    const glyph = { text: character, style: styleAt(text, offset) };
    offset += character.length;
    if (character === '\n') {
      lines.push(line);
      line = [];
      continue;
    }
    line.push(glyph);
    if (line.length > 1 && width(line) > limit) {
      let split = -1;
      for (let i = line.length - 2; i > 0; i--)
        if (line[i].text === ' ') {
          split = i;
          break;
        }
      if (split > 0) {
        lines.push(line.slice(0, split));
        line = line.slice(split + 1);
      } else {
        lines.push(line.slice(0, -1));
        line = [glyph];
      }
    }
  }
  lines.push(line);
  const runs: RichRun[] = [];
  let top = 0;
  for (const glyphs of lines) {
    const size = Math.max(
      text.size,
      ...glyphs.map((glyph) => glyph.style.size),
    );
    let x = 0;
    const y = top + (size - text.size) * 0.95;
    for (const run of segments(glyphs)) {
      runs.push({ ...run, x, y });
      x += measure(run.text, run.style);
    }
    top += size * 1.2;
  }
  return { runs, height: top + 2 * (text.padding ?? 0) };
}

export function textRuns(
  text: TextOverlay,
  measure: (value: string, style: TextStyle) => number,
): RichRun[] {
  if (text.spans?.length) return layoutRichText(text, measure).runs;
  return (text.lines ?? text.text.split('\n')).map((value, index) => ({
    text: value,
    style: styleAt(text, 0),
    x: 0,
    y: index * text.size * 1.2,
  }));
}
