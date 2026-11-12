import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";

export type FigureRegion = {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

type Matrix = [number, number, number, number, number, number];

function multiply(left: Matrix, right: Matrix): Matrix {
  const [a, b, c, d, e, f] = left;
  const [g, h, i, j, k, l] = right;
  return [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
}

export async function selectRepresentativeFigure(buffer: ArrayBuffer): Promise<FigureRegion | null> {
  const loading = getDocument({ data: new Uint8Array(buffer.slice(0)), disableFontFace: true, maxImageSize: 8_000_000 });
  try {
    const document = await loading.promise;
    // Inspect only until the first page with a qualifying figure. Cap very long
    // documents so a figure-free PDF cannot monopolize the thumbnail endpoint.
    const lastPage = Math.min(document.numPages, 40);
    for (let number = 2; number <= lastPage; number++) {
      let bestOnPage: { region: FigureRegion; score: number } | null = null;
      const page = await document.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const captions = content.items
        .filter((item) => "str" in item && /\b(?:fig(?:ure)?\.?)\s*\d+/i.test(item.str))
        .map((item) => {
          if (!("str" in item)) return 0;
          return viewport.convertToViewportPoint(item.transform[4], item.transform[5])[1] / viewport.height;
        });
      const operators = await page.getOperatorList();
      const stack: Matrix[] = [];
      let matrix: Matrix = [1, 0, 0, 1, 0, 0];
      for (let index = 0; index < operators.fnArray.length; index++) {
        const op = operators.fnArray[index];
        if (op === OPS.save) stack.push([...matrix]);
        else if (op === OPS.restore) matrix = stack.pop() ?? [1, 0, 0, 1, 0, 0];
        else if (op === OPS.transform) matrix = multiply(matrix, operators.argsArray[index] as Matrix);
        else if (op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject) {
          const corners: [number, number][] = [[0, 0], [1, 0], [0, 1], [1, 1]];
          const points = corners.map(([x, y]) => viewport.convertToViewportPoint(
            matrix[0] * x + matrix[2] * y + matrix[4],
            matrix[1] * x + matrix[3] * y + matrix[5],
          ));
          const x1 = Math.max(0, Math.min(...points.map((point) => point[0])) / viewport.width);
          const y1 = Math.max(0, Math.min(...points.map((point) => point[1])) / viewport.height);
          const x2 = Math.min(1, Math.max(...points.map((point) => point[0])) / viewport.width);
          const y2 = Math.min(1, Math.max(...points.map((point) => point[1])) / viewport.height);
          const width = x2 - x1;
          const height = y2 - y1;
          const area = width * height;
          if (width < 0.23 || height < 0.13 || area < 0.065 || area > 0.6) continue;
          const ratio = width / height;
          if (ratio < 0.45 || ratio > 3.5) continue;
          const nearbyCaption = captions.some((y) => y >= y2 - 0.03 && y <= y2 + 0.16);
          const score = area * (nearbyCaption ? 2 : 1);
          if (!bestOnPage || score > bestOnPage.score) {
            bestOnPage = { region: { page: number, x: x1, y: y1, width, height }, score };
          }
        }
      }
      page.cleanup();
      if (bestOnPage) return bestOnPage.region;
    }
    return null;
  } finally {
    await loading.destroy();
  }
}
