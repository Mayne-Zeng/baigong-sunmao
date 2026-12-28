import { categories, kinds } from '@/product/model'
import type { Inventory } from './assetArchive'

// This offline index needs neither a login nor an external renderer. Only fixed markup is executable.
const escape = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

export function inventory({ project, packages, assets }: Inventory) {
  const releases = packages.map((p) => escape(p.product + ' ' + p.version)).join(' · ')
  const names = new Map(
    packages.flatMap((p) =>
      p.capabilities.map(
        (c) =>
          [
            p.releaseId + '/' + c.id,
            (packages.length > 1 ? p.product + ' / ' : '') + c.domain + ' / ' + c.name,
          ] as const,
      ),
    ),
  )
  const directory = packages
    .map(
      (p) =>
        '<details><summary>' +
        escape(p.product + ' ' + p.version) +
        ' · 功能清单（' +
        p.capabilities.length +
        '）</summary>' +
        p.capabilities
          .map((c) => '<p><b>' + escape(c.domain + ' / ' + c.name) + '</b>　' + escape(c.statement) + '</p>')
          .join('') +
        '</details>',
    )
    .join('')
  const options = categories
    .map((k) => {
      const n = assets.filter((a) => a.category === k).length
      return n ? '<option value="' + k + '">' + kinds[k] + '（' + n + '）</option>' : ''
    })
    .join('')
  const rows = assets.map((a) => {
    const caps = a.uses.map((u) => escape(names.get(u.releaseId + '/' + u.capabilityId)!))
    const scope = !caps.length
      ? '产品公共'
      : caps.length <= 2
        ? caps.join('<br>')
        : '<details><summary>共用 · ' + caps.length + ' 项能力</summary>' + caps.join('<br>') + '</details>'
    const files = a.files
      .slice()
      .sort((a, b) => Number(b.origin === 'original') - Number(a.origin === 'original'))
      .map(
        ({ path, projectPath, origin }) =>
          '<a href="' +
          path.split('/').map(encodeURIComponent).join('/') +
          '">' +
          escape(projectPath) +
          '</a> <small>' +
          { original: '项目原件', registered: '套餐原文', generated: '生成入口' }[origin] +
          '</small>',
      )
    return (
      '<tr data-type="' +
      a.category +
      '"><td>' +
      '<b>' +
      escape(a.name) +
      '</b><br>' +
      files.join('<br>') +
      '</td><td>' +
      kinds[a.category] +
      '</td><td>' +
      escape(a.revision) +
      '</td><td>' +
      scope +
      '</td></tr>'
    )
  })
  const allFiles = assets.flatMap((a) => a.files)
  const originals = allFiles.filter((f) => f.origin === 'original').length
  return `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><title>${escape(project.name)} · 资产清单与项目还原</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;max-width:1180px;padding:36px 46px 70px;background:#f6f9f8;color:#193933;font:15px/1.65 system-ui,sans-serif}
header{border-top:4px solid #116856;padding:20px 0 16px}h1{margin:5px 0;font-size:29px}
a,b{color:#0b6855}a{text-underline-offset:4px}p{color:#536c66;margin:6px 0}
nav{display:flex;align-items:center;gap:12px;padding:12px 0;position:sticky;top:0;background:#f6f9f8}
input,select{border:1px solid #c2d6cf;border-radius:8px;background:white;padding:9px 12px;font:inherit}input{width:42%}output{margin-left:auto}
table{width:100%;background:white;border-collapse:collapse;table-layout:fixed}
td,th{text-align:left;border-bottom:1px solid #dee9e4;padding:12px 18px;vertical-align:top;overflow-wrap:anywhere}
td a{font:13px/1.6 monospace}small{white-space:nowrap;color:#61726d}th:first-child{width:50%}th{background:#dfeee9}th:nth-child(2),th:nth-child(3){width:12%}summary{cursor:pointer;color:#116856}code{font-size:13px}
</style>
<header><b>百工·榫卯　/　项目资产还原</b><h1>${escape(project.name)} · 资产清单</h1>
<strong>${releases}　·　${names.size} 项能力　·　${assets.length} 份资产</strong>
<p>项目原件 ${originals} 个　·　还原后共 ${allFiles.length + 2} 个文件　·　按项目相对路径写入<a href="manifest.json">查看 JSON 清单</a></p>
<p>在解压目录执行以下命令，将目标目录换成接收项目。相同文件跳过，检测到差异会停止。无需联网，使用 Node.js 20 或更高版本。</p><pre>node restore.mjs --check ../my-project
node restore.mjs --apply ../my-project
node restore.mjs --verify ../my-project</pre><p>还原后在接收项目根目录运行 <code>node .sunmao/lookup.mjs</code> 查看能力与文件。业务仓库源码单独交付。</p>${directory}</header>
<nav><input type="search" aria-label="搜索" placeholder="搜索资产、业务域或能力"><select aria-label="类别"><option value="">全部类别</option>${options}</select><output></output></nav>
<table><thead><tr><th>资产与项目目标路径</th><th>类别</th><th>固定修订</th><th>关联能力</th></tr></thead>
<tbody>${rows.join('\n')}</tbody></table>
<script>
const input=document.querySelector('input'), select=document.querySelector('select')
function filter(){
  const q=input.value.trim().toLowerCase()
  let count=0
  for(const row of document.querySelectorAll('tbody tr')){
    row.hidden=!!(select.value && row.dataset.type!==select.value)||!row.textContent.toLowerCase().includes(q)
    if(!row.hidden)count++
  }
  document.querySelector('output').textContent='显示 '+count+' / ${assets.length} 份'
}
input.oninput=select.onchange=filter
filter()
</script></html>`
}
