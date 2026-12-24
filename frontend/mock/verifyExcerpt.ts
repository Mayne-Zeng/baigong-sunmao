import { createRequire } from 'node:module'
import { dirname, join, sep } from 'node:path'
import { parseSource, pdfText } from '../src/studio/source.ts'
import type { Fields, Person } from '../src/work/types.ts'
import { readFile } from './imports.ts'
import { need, check, type Workspace } from './work.ts'

export async function verifyExcerpt(db: Workspace, a: Person, f: Fields) {
  const { name, fileRef, rows } = JSON.parse(need(f.text))
  const file = readFile(db, a, fileRef)
  check(typeof name === 'string' && name.length <= 255 && Array.isArray(rows) && a.writer)
  const bytes = new Uint8Array(file.bytes)
  const fonts =
    join(dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'standard_fonts') + sep
  // Parse XML in an isolated document, without running scripts or loading subresources.
  const packageName = 'jsdom'
  const { JSDOM } = await import(packageName)
  const document = new JSDOM('')
  try {
    const actual = await parseSource(bytes, name, document.window.DOMParser, async (data) =>
      pdfText(await import('pdfjs-dist/legacy/build/pdf.mjs'), data, fonts),
    )
    check(JSON.stringify(actual) === JSON.stringify(rows), '摘录和原文不符')
    return file.id
  } finally {
    document.window.close()
  }
}
