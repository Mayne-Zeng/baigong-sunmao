import { unzipSync } from 'fflate'

export type Excerpt = { position: string; text: string }
const decode = (data: Uint8Array) => new TextDecoder('utf-8', { fatal: true }).decode(data)
function documentOf(data: Uint8Array | undefined, Parser: typeof DOMParser) {
  if (!data) throw Error('文件结构不完整')
  const source = decode(data)
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw Error('不支持外部实体')
  const document = new Parser().parseFromString(source, 'application/xml')
  if (document.querySelector('parsererror')) throw Error('文档结构无法解析')
  return document
}
const nodes = (parent: Document | Element, name: string) => Array.from(parent.getElementsByTagNameNS('*', name))
function readOffice(file: Uint8Array, word: boolean, Parser: typeof DOMParser) {
  const xml = (data?: Uint8Array) => documentOf(data, Parser)
  let bytes = 0
  const archive = unzipSync(file, {
    filter: (item) => {
      if (
        !/^(word\/document.xml|xl\/(workbook.xml|_rels\/workbook.xml.rels|sharedStrings.xml|worksheets\/sheet\d+.xml))$/.test(
          item.name,
        )
      )
        return false
      bytes += item.originalSize
      if (bytes > 12 * 1024 * 1024) throw Error('解压内容过大，请拆分后再试')
      return true
    },
  })
  const rows: Excerpt[] = []
  if (word) {
    const doc = xml(archive['word/document.xml'])
    const tables = nodes(doc, 'tbl')
    nodes(doc, 'p').forEach((p, i) => {
      const text = nodes(p, 't')
        .map((n) => n.textContent ?? '')
        .join('')
        .trim()
      if (!text) return
      const table = tables.find((t) => t.contains(p))
      let position = '段落 ' + (i + 1)
      if (table) {
        const tr = nodes(table, 'tr').find((r) => r.contains(p))
        const cell = tr && nodes(tr, 'tc').find((c) => c.contains(p))
        if (tr && cell)
          position =
            '表 ' +
            (tables.indexOf(table) + 1) +
            ' · 行 ' +
            (nodes(table, 'tr').indexOf(tr) + 1) +
            ' 列 ' +
            (nodes(tr, 'tc').indexOf(cell) + 1) +
            ' · ' +
            position
      }
      rows.push({ position, text })
    })
  } else {
    const book = xml(archive['xl/workbook.xml'])
    const rels = nodes(xml(archive['xl/_rels/workbook.xml.rels']), 'Relationship')
    const strings = archive['xl/sharedStrings.xml']
      ? nodes(xml(archive['xl/sharedStrings.xml']), 'si').map((n) => n.textContent ?? '')
      : []
    for (const sheet of nodes(book, 'sheet')) {
      const id = sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')
      const target = rels.find((r) => r.getAttribute('Id') === id)?.getAttribute('Target')
      if (!target || !/^((\/)?xl\/)?worksheets\/sheet\d+\.xml$/.test(target)) throw Error('工作表位置不可核实')
      const doc = xml(
        archive[target.startsWith('/') ? target.slice(1) : target.startsWith('xl/') ? target : 'xl/' + target],
      )
      for (const row of nodes(doc, 'row')) {
        const cells = nodes(row, 'c')
          .map((c) => {
            const pos = c.getAttribute('r')
            const raw = nodes(c, 'v')[0]?.textContent ?? ''
            const text = nodes(c, 'f').length
              ? '[公式，需人工核对]'
              : c.getAttribute('t') === 's'
                ? strings[Number(raw)]
                : c.getAttribute('t') === 'inlineStr'
                  ? nodes(c, 'is')[0]?.textContent
                  : raw
            if (!pos || text === undefined) throw Error('存在无法定位的单元格')
            return { pos, text: text ?? '' }
          })
          .filter((c) => c.text.trim())
        if (cells.length)
          rows.push({
            position: sheet.getAttribute('name') + ' · ' + cells.map((c) => c.pos).join('、'),
            text: cells.map((c) => c.text).join(' | '),
          })
      }
    }
  }
  return rows
}
export async function pdfText(pdf: typeof import('pdfjs-dist'), bytes: Uint8Array, standardFontDataUrl?: string) {
  const task = pdf.getDocument({
    standardFontDataUrl,
    data: bytes,
    isEvalSupported: false,
    useWorkerFetch: false,
    disableFontFace: true,
  })
  try {
    const doc = await task.promise
    if (doc.numPages > 100) throw Error('请拆分为不超过 100 页的文件')
    const lines: Excerpt[] = []
    for (let page = 1; page <= doc.numPages; page++) {
      const content = await (await doc.getPage(page)).getTextContent()
      let text = '',
        n = 0
      const flush = () => {
        if (text.trim()) lines.push({ position: '第 ' + page + ' 页 · 文本行 ' + ++n, text: text.trim() })
        text = ''
      }
      for (const item of content.items)
        if ('str' in item) {
          text += item.str
          if (item.hasEOL) flush()
        }
      flush()
      if (!n) throw Error('第 ' + page + ' 页没有可靠文本，请补传文字版')
    }
    return lines
  } finally {
    await task.destroy()
  }
}
export async function parseSource(
  data: Uint8Array,
  name: string,
  Parser: typeof DOMParser,
  readPdf: (bytes: Uint8Array) => Promise<Excerpt[]>,
): Promise<Excerpt[]> {
  const ext = name.split('.').pop()?.toLowerCase()
  let rows: Excerpt[]
  if (ext === 'docx' || ext === 'xlsx') rows = readOffice(data, ext === 'docx', Parser)
  else if (ext === 'pdf') rows = await readPdf(data)
  else if (['txt', 'md', 'csv', 'tsv', 'json', 'yaml', 'yml', 'sql'].includes(ext ?? '')) {
    const text = decode(data)
    if (text.includes('\0')) throw Error('无法识别为文本')
    rows = text
      .split(/\r?\n/)
      .map((text, i) => ({ position: '第 ' + (i + 1) + ' 行', text }))
      .filter((x) => x.text.trim())
  } else throw Error('不支持此格式，请转为文本或 Office 开放格式')
  if (!rows.length) throw Error('没有可核对的文字')
  if (rows.length > 3000 || JSON.stringify(rows).length > 90000) throw Error('摘录过长，请拆分文件')
  return rows
}
