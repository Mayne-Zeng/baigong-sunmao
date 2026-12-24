import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { InitialPasswords } from './work.ts'

// Private to this local demo installation. Keep initial credentials outside Vite's root.
const folder = resolve(process.cwd(), '..', '.local')
const file = resolve(folder, 'sunmao-login.json')
export function localPasswords(): InitialPasswords {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const generate = () => randomUUID().replaceAll('-', '').slice(0, 14)
  try {
    const data: InitialPasswords = {
      admin: generate(),
      product: generate(),
      project: generate(),
      member: generate(),
    }
    writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
  }
  const data = JSON.parse(readFileSync(file, 'utf8')) as InitialPasswords
  for (const key of ['admin', 'product', 'project', 'member'] as const) {
    if (typeof data[key] !== 'string' || data[key].length < 8)
      throw Error('请检查 .local/sunmao-login.json 中的本机演示初始密码')
  }
  return data
}
