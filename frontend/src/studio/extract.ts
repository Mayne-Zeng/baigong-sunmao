import { parseSource, pdfText, type Excerpt } from './source.ts'
export type { Excerpt }
async function readPdf(bytes: Uint8Array) {
  const pdf = await import('pdfjs-dist')
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdf.GlobalWorkerOptions.workerSrc = worker.default
  return pdfText(pdf, bytes)
}
export async function extract(file: File): Promise<Excerpt[]> {
  if (!file.size || file.size > 8 * 1024 * 1024) throw Error('空文件或超过 8 MiB，请拆分后补传')
  const data = new Uint8Array(await file.arrayBuffer())
  return parseSource(data, file.name, DOMParser, readPdf)
}
