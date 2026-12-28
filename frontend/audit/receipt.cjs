// Keep only named actions and their outcomes. Never persist input, cookies or test traces.
const { writeFileSync } = require('node:fs')
const { basename, join } = require('node:path')
const cases = require('./cases.json')
const entries = new Map(Object.entries(cases).map(([id, [file, title]]) => [file + '.spec.ts/' + title, id]))
class PageReceipt {
  results = {}
  onTestEnd(test, result) {
    const file = basename(test.location.file)
    const id = entries.get(file + '/' + test.title)
    if (!id) throw Error('未登记的用例 ' + file)
    const steps = []
    const descend = (items) => {
      for (const s of items) {
        if (s.category === 'test.step') steps.push(s.title)
        descend(s.steps)
      }
    }
    descend(result.steps)
    this.results[id] = { file, line: test.location.line, title: test.title, status: result.status, steps }
  }
  onEnd(run) {
    const missing = Object.keys(cases).filter((id) => this.results[id]?.status !== 'passed')
    const body = { date: new Date().toLocaleDateString('sv-SE'), status: run.status, tests: this.results }
    const output = process.env.PC_RECEIPT || join(__dirname, 'evidence.json')
    if (missing.length || run.status !== 'passed') {
      console.error('未通过或未执行', missing.join(' '))
      writeFileSync(output + '.failed', JSON.stringify(body, null, 2))
      return { status: 'failed' }
    }
    writeFileSync(output, JSON.stringify(body, null, 2) + '\n')
  }
}
module.exports = PageReceipt
