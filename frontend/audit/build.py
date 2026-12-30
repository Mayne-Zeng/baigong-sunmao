"""Build the local, offline PC review from Markdown and dated verification records."""
from pathlib import Path
import json, re, sys
from collections import Counter

ROOT = Path(__file__).resolve().parent
OUT = ROOT.parents[1] / "docs/roadmap/mf/page-audit"
def load(path):
    return json.loads(path.read_text(encoding="utf-8"))
def rows(path, columns):
    result = []
    for number, line in enumerate((ROOT/path).read_text(encoding="utf-8").splitlines(),1):
        if not line.startswith("|") or line.startswith(("|---", "| 编号", "| 日期")):
            continue
        cells = [x.strip() for x in line.strip("|").split("|")]
        if len(cells)!=columns or not all(cells):
            raise ValueError(f"{path}:{number} 需要 {columns} 个非空字段")
        result.append(cells)
    return result

catalog = rows("catalog.md",9)
changes = rows("changes.md",7)
suite = load(ROOT/"evidence.json")
cases = load(ROOT/"cases.json")
evidence = suite["tests"]
def check(cond,message):
    if not cond: raise ValueError(message)
check(suite["status"]=="passed" and cases.keys()==evidence.keys(), "未取得整轮回归记录")
for code, (file,title) in cases.items():
    entry = evidence[code]
    check(entry["status"]=="passed" and entry["file"]==file+".spec.ts" and entry["title"]==title, code+" 用例结果不匹配")
    check((ROOT.parent/"e2e"/entry["file"]).is_file(),code+" 缺测试文件")
example = load(OUT/"sample.json") if (OUT/"sample.json").is_file() else None
if example:
    check(example.get("status")=="passed" and example.get("date"),"样本没有通过记录")
    features, originals = example["features"], example["records"]
    check(all(r.get("focused") and r.get("readable") and r.get("editableTarget") for r in originals),"预览检查未完成")
    check(len(features)==44 and len({f["domain"] for f in features})==10,"样本功能数量不符")
    check(all(len(f['counts'])==8 and min(f['counts'])>=0 for f in features),"缺分类结果")
    check(len(originals)==104 and len({r['category'] for r in originals})==8, "样本原件数量不符")
    check(all(r['page']==i//7+1 for i,r in enumerate(originals)),"页序不符")
extra = {"Z01":"统一工作台首页分组、回流展开及项目入口","Z02":"44 项功能逐项切换八类，核对可见行数和空态","Z03":"104 份原件逐份开启、核对修订与编辑目标","Z04":"实际演示的原件候选、侧栏、编辑回程及表单","U01":"用户 15173 现场只读走查，实际窗口复核编辑入口和两处间距"}
extra["M02"] = "本地账号模式 · 合成账号和 PostgreSQL · dev/verify-product.py 与 frontend/identity/product.mjs"
extra["M03"] = "本地账号与独立开发卷 · dev/verify-assets.py 和 frontend/identity/assets.mjs"
extra["N03"] = "M03 重验 · dev/verify-library.py、frontend/identity/library.mjs 与 typed 组件逐型回归"
extra["FR3"] = "个人资产保存点回读"
extra["SV6"] = "整份保存、版本核对及差异"
extra["SC5"] = "搜索清空、组合筛选与页签标题"
extra["IN4"] = "产品资产范围、文本附件与横幅操作"
extra["ED3"] = "产品原件统计、登记及九类编辑器"
extra["VR5"] = "资产截图反馈 · 三段版号、原件详情与版本历史"
extra["UX3"] = "资产中心 PC 体验 · 账号模式和 1024/1440 走查"
keys = set()
for r in catalog:
    code=r[0]
    check(re.fullmatch(r"[PA]\d\d-\d\d",code) and code not in keys,"编号重复或无效 "+code)
    check(r[1]=={"P":"产品管理","A":"资产中心"}[code[0]],code+" 模块前缀不一致")
    check(r[-1] in {"已核对","已修复","拦截验证","条件模拟","待复核","已记录问题"},"状态未知 "+code)
    keys.add(code)
touched=set()
for line in changes:
    ids=set(line[2].split())
    check(ids<=keys,"变更引用未知编号 "+str(ids-keys))
    touched.update(ids)
for record in catalog+changes:
    codes=set(record[7 if len(record)==9 else 6].split())
    if len(record)==9 and record[-1] in {"待复核","已记录问题"}:continue
    check(codes<=set(evidence)|set(extra),"无对应证据 "+str(codes-set(evidence)-set(extra)))
    if len(record)==9 and record[-1]=="已修复":
        check(record[0] in touched,"已修复项缺少变更记录 "+record[0])
shots = [s for s in ['form','library','reader','editor','center'] if (OUT/(s+'.png')).is_file()]
absent = set()
for key, title in extra.items():
    if key == "M02" and (OUT.parents[1]/"m02/README.md").is_file() and (ROOT.parent/"identity/product.mjs").is_file():
        extra[key] += " · 见 docs/roadmap/m02/README.md"
    elif key == "M03" and (OUT.parents[1]/"m03/README.md").is_file() and (ROOT.parent/"identity/assets.mjs").is_file():
        extra[key] += " · 见 docs/roadmap/m03/README.md"
    elif key == "N03" and (ROOT.parent/"identity/library.mjs").is_file() and (ROOT.parent.parent/"dev/verify-library.py").is_file():
        extra[key] += " · 本地身份模式，原八类测试独立保留"
    elif key == "FR3" and (ROOT.parent/"identity/library.mjs").is_file():
        extra[key] += " · frontend/identity/library.mjs 双窗口丢响应回查"
    elif key == "SV6" and (ROOT.parent/"src/studio/library/AssetSave.tsx").is_file() and (ROOT.parent/"identity/assets.mjs").is_file():
        extra[key] += " · originalChanges.test.ts、账号联验与产品原件回程"
    elif key == "SC5" and (ROOT.parent/"src/shared/Search.test.tsx").is_file():
        extra[key] += " · Search.test.tsx、workspace.spec.ts、账号联验及 PC 走查"
    elif key == "IN4" and (ROOT.parent/"identity/assets.mjs").is_file() and (ROOT.parent/"src/studio/Attachments.tsx").is_file():
        extra[key] += " · frontend/identity/assets.mjs、studio.spec.ts、components.spec.ts 和 PC 两档实测"
    elif key == "ED3" and all((ROOT.parent/"identity"/name).is_file() for name in ("library.mjs","assets.mjs")):
        extra[key] += " · 账号入口、editing.test.tsx、inventory.test.ts 与双宽度实测"
    elif key == "VR5" and all((ROOT.parent/"identity"/name).is_file() for name in ("library.mjs","assets.mjs","product.mjs")):
        extra[key] += " · dev/verify-assets.py、dev/verify-product.py 和 PC 交互复验"
    elif key == "UX3" and all((ROOT.parent/"identity"/name).is_file() for name in ("library.mjs","assets.mjs")):
        extra[key] += " · frontend/identity/library.mjs、assets.mjs 和 DESIGN.md"
    elif key == "U01" and (OUT/'onsite.md').is_file():
        extra[key] = "现场记录 · 2026-12-28 · "+title
    elif key.startswith("Z") and example:
        extra[key] = "样本走查 · "+example["date"]+" · "+title
    else:
        absent.add(key)
        extra[key] = "历史记录，现场证据未随附 · "+title
for line in catalog:
    missing = set(line[7].split()) & absent
    if missing:
        line[6] += "（"+", ".join(sorted(missing))+" 现场证据未随附）"
        line[8] = "待复核"
payload = dict(date=suite["date"],rows=catalog,log=changes,sample=example,tests=evidence,extra=extra,shots=shots)
script=json.dumps(payload,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')
template=(ROOT/'template.html').read_text(encoding='utf-8')
check(template.count('@@AUDIT@@')==1, "模板缺少唯一数据入口")
html=template.replace('@@AUDIT@@',script)
target=OUT/'index.html'
if '--check' in sys.argv:
    check(target.read_text(encoding='utf-8')==html, 'HTML 已过时，请重建')
else:
    OUT.mkdir(parents=True,exist_ok=True)
    target.write_text(html,encoding='utf-8')
print(target,len(catalog),dict(Counter(r[1] for r in catalog)),dict(Counter(r[-1] for r in catalog)),len(changes),'changes',len(cases),'tests')
