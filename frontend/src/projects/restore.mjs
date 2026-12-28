// This file is shipped verbatim with the manifest digest filled in at download time.
// Node.js 20+. Offline only. Never invoke project hooks or any of the restored files.
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, unlinkSync, rmdirSync, writeFileSync } from 'node:fs'
import { dirname, join, parse, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const payload = join(root, 'project')
const sha = (data) => createHash('sha256').update(data).digest('hex')
const manifestHash = '__SUNMAO_MANIFEST_SHA256__'
const stat = (path) => lstatSync(path, { throwIfNoEntry: false })

function validate(path) {
  const parts = path.split('/')
  if (
    !['.agents', 'specs', 'knowledges', 'tools', 'tests', '.sunmao'].includes(parts[0]) ||
    parts.length < 2 ||
    parts.some(
      (s) =>
        !/^[a-zA-Z0-9._一-龥-]+$/.test(s) ||
        s.endsWith('.') ||
        /^(?:\.git|\.env|con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s),
    )
  ) {
    throw Error('无效项目路径 ' + path)
  }
}

function checkDirectory(dir, create, added) {
  if (dir === dirname(dir)) return
  checkDirectory(dirname(dir), create, added)
  const s = stat(dir)
  if (s && !s.isDirectory()) throw Error('目录包含链接或非目录项 ' + dir)
  if (!s && create) {
    mkdirSync(dir)
    added.push(dir)
  }
}

function read(path, hash) {
  if (!stat(path)?.isFile()) throw Error('文件缺失或为链接 ' + path)
  const data = readFileSync(path)
  if (sha(data) !== hash) throw Error('校验失败 ' + path)
  return data
}

function restore(mode, folder) {
  if (!['--check', '--apply', '--verify'].includes(mode) || !folder || process.argv.length !== 4) {
    throw Error('用法　node restore.mjs --check|--apply|--verify <目标项目目录>')
  }
  const target = resolve(folder)
  if (
    target === parse(target).root ||
    target === root ||
    target.startsWith(root + sep) ||
    root.startsWith(target + sep)
  )
    throw Error('请选择解压目录以外的项目目录')
  checkDirectory(target, false)
  const manifestPath = join(root, 'manifest.json')
  const data = JSON.parse(read(manifestPath, manifestHash))
  if (data.format !== 'sunmao.project.v1' || !data.assets.length) throw Error('无法识别交付清单')
  const entries = data.assets.flatMap((a) => a.files).concat(data.support)
  entries.push({ projectPath: '.sunmao/manifest.json', sha256: manifestHash })
  const seen = new Set(),
    todo = [],
    conflicts = []
  for (const item of entries) {
    const { projectPath: path, sha256, executable } = item
    validate(path)
    const key = path.toLowerCase()
    if (seen.has(key)) throw Error('重复路径 ' + path)
    seen.add(key)
    const src = join(payload, path)
    checkDirectory(dirname(src), false)
    const body = read(src, sha256)
    const dest = join(target, path)
    checkDirectory(dirname(dest), false)
    const current = stat(dest)
    if (!current) todo.push({ path, body, dest, executable })
    else if (
      !current.isFile() ||
      sha(readFileSync(dest)) !== sha256 ||
      (executable && process.platform !== 'win32' && !(current.mode & 0o111))
    )
      conflicts.push(path)
  }
  console.log(data.project.name, data.packages.map((p) => p.product + ' ' + p.version).join('、'))
  console.log(
    '文件',
    entries.length,
    '相同',
    entries.length - todo.length - conflicts.length,
    '缺少',
    todo.length,
    '冲突',
    conflicts.length,
  )
  if (conflicts.length) {
    for (const path of conflicts) console.error('保留已有文件', path)
    throw Error('存在本地差异，未写入任何文件。请在干净目录还原后手动合并。')
  }
  if (mode === '--verify' && todo.length) throw Error('文件缺失 ' + todo.map((x) => x.path).join('、'))
  if (mode !== '--apply') return
  const written = [],
    dirs = []
  try {
    for (const entry of todo) {
      checkDirectory(dirname(entry.dest), true, dirs)
      writeFileSync(entry.dest, entry.body, { flag: 'wx', mode: entry.executable ? 0o755 : 0o644 })
      written.push(entry)
      read(entry.dest, sha(entry.body))
    }
  } catch (err) {
    for (const f of written.reverse())
      try {
        if (stat(f.dest)?.isFile() && sha(readFileSync(f.dest)) === sha(f.body)) unlinkSync(f.dest)
      } catch {}
    for (const dir of dirs.reverse())
      try {
        rmdirSync(dir)
      } catch {}
    throw err
  }
  console.log('已还原', written.length, '个文件至', target)
}
try {
  restore(process.argv[2], process.argv[3])
} catch (err) {
  console.error(err.message)
  process.exitCode = 1
}
