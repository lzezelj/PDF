export function wrapText(
  text: string,
  width: number,
  measure: (text: string) => number,
): string[] {
  return text.split('\n').flatMap((paragraph) => {
    const lines: string[] = [];
    let remaining = Array.from(paragraph);
    while (remaining.length && measure(remaining.join('')) > width) {
      let fit = 1;
      while (
        fit < remaining.length &&
        measure(remaining.slice(0, fit + 1).join('')) <= width
      )
        fit++;
      const lastSpace = remaining.slice(0, fit + 1).lastIndexOf(' ');
      const end = lastSpace > 0 ? lastSpace : fit;
      lines.push(remaining.slice(0, end).join('').trimEnd());
      remaining = remaining.slice(end);
      while (remaining[0] === ' ') remaining.shift();
    }
    lines.push(remaining.join(''));
    return lines;
  });
}
