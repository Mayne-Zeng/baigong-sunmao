// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { it, expect } from 'vitest'

it('业务页面经共享表单、字段和反馈组件处理校验及提示', () => {
  const problems: string[] = []
  for (const path of readdirSync('src', { recursive: true, encoding: 'utf8' })) {
    if (!path.endsWith('.tsx') || path.endsWith('.test.tsx')) continue
    const file = path.replaceAll('\\', '/')
    const source = ts.createSourceFile(file, readFileSync(join('src', path), 'utf8'), ts.ScriptTarget.Latest, true)
    const shared = file.startsWith('components/ui/')
    const report = (node: ts.Node, what: string) =>
      problems.push(file + '#L' + (source.getLineAndCharacterOfPosition(node.getStart()).line + 1) + ' ' + what)
    function check(node: ts.Node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const name = node.tagName.getText()
        const attrs = node.attributes.properties
        if (name === 'form' && file !== 'components/ui/form.tsx') report(node, '使用 Form 或 CommandForm')
        if (
          (name === 'input' || name === 'textarea') &&
          attrs.some((x) => ts.isJsxAttribute(x) && x.name.getText() === 'required') &&
          !shared
        )
          report(node, '使用 FormInput 或 FormArea')
        if (
          !shared &&
          attrs.some(
            (x) =>
              ts.isJsxAttribute(x) &&
              x.name.getText() === 'role' &&
              x.initializer &&
              ts.isStringLiteral(x.initializer) &&
              x.initializer.text === 'alert',
          )
        )
          report(node, '使用 Feedback')
      }
      if (
        ts.isCallExpression(node) &&
        /^(?:(?:window|globalThis)\.)?(alert|confirm|prompt)$|\.reportValidity$/.test(node.expression.getText())
      )
        report(node, '禁止原生弹窗，使用表单反馈或 useConfirm')
      ts.forEachChild(node, check)
    }
    check(source)
  }
  expect(problems).toEqual([])
})
