# PC 前端校验与操作反馈规范

[前端说明](README.md) · [基础表单](src/components/ui/form.tsx) · [校验规则](src/components/ui/validation.ts) · [提示组件](src/components/ui/feedback.tsx) · [状态样式](src/components/ui/feedback.css) · [确认框](src/components/ui/confirm.tsx)

适用于主应用的表单、弹窗、独立操作、查询和异常恢复。新增页面和修改旧页面时遵循同一套反馈规则。业务校验与权限最终由服务端判断，前端只校验界面已知且可确定的条件。

服务端拒绝遵守[统一异常](../dev/problems/README.md)。改密等有明确字段的错误交给 Form 的 serverIssue 归焦并显示，不再在按钮旁重复。请求结果不明时保留原操作的恢复方式，敏感提交只重读状态。

## 1　先确定用户该在哪里处理

| 情形 | 反馈位置 | 交互要求 |
| --- | --- | --- |
| 必填文本为空 | 输入框内部 | 保留字段标题。使用红色描边、警示图标和短提示，如「请输入密码」。框内空间不足时把文字放在下方 |
| 已有值但格式、范围、长度不对 | 当前控件下方 | 保留原值、选区与修正空间。写明约束，如「不能大于 100」。禁止用报错文字覆盖用户输入 |
| 日期、月份 | 输入框及下方 | 空值同文本。无效日期说明可接受的格式。日历选择与键入共用规则。独立筛选可在失焦时检查，提交型表单不在失焦时推移提交按钮 |
| 必选项、确认勾选 | 下拉触发器或复选框旁 | 标明需要做的选择。不能把空值或无可选项当作用户已经确认。不要只改变颜色 |
| 账号密码组合、重名或跨字段业务错误 | 提交按钮及同一表单内 | 按钮保留动作名，失败时切换描边和文字状态。紧邻操作显示原因和修正建议。组合认证失败不得猜测哪个字段有误 |
| 提交中 | 发起操作的按钮 | 标明忙碌状态并防重复。其他互斥操作可暂时禁用，不能让每个按钮都显示正在处理 |
| 读取失败、权限不足 | 发生问题的区块或页面 | 保留可继续阅读的其他部分。有恢复办法才提供重试。无权时不暴露对象名称、数量、正文或内部路径 |
| 版本冲突、部分完成、结果待核 | 原操作附近，必要时保留在工作区 | 显示已发生的结果和下一步。保留原输入，按原请求核对回执。不得自动换新命令重发。敏感操作按原策略重新读取状态 |
| 操作成功 | 工作区轻提示或结果本身 | 附加成功提示使用 status，5 秒后收起。需要用户处理的内容不使用自动消失的提示 |
| 有损操作需要确认 | 站内确认框 | 标题写对象和动作，正文写影响。默认聚焦取消或继续编辑，Esc 取消并归还焦点。刷新和关闭标签页仍由浏览器保护未保存输入 |

同一原因只在一个范围内说明。弹窗内的错误留在弹窗内。不要同时弹窗、显示全局提示又在表单内重复同一句话。

## 2　校验时机与可访问性

1. 初始不报错。点击提交或按回车后检查当前表单的所有有效控件，定位第一个可编辑的错误项。隐藏、只读、禁用和不适用的字段不参与普通必填判断。
2. 修正过程中只复核已标错项。修正一项即清除该项状态，保留其他问题。字段退出当前条件、重置表单或切换业务对象时同步清理过期提示。服务端错误不依赖提示原文做字符串匹配。
3. 组件使用稳定的标签或可访问名称。错误项设置 aria-invalid，并用 aria-describedby 关联具体提示。每份表单只播报一次错误摘要。提示文字不能只存在于颜色、鼠标悬停或占位符里。
4. 保留 required、minLength、min、max、step 和 pattern 等语义。由公共表单关闭原生提交气泡，并在校验通过后调用业务提交。不得调用 reportValidity 或以移除必填约束来规避提示。
5. 提示写明发生了什么、用户可以怎么处理。不要直接展示异常堆栈、内部错误码、原始请求、密码、令牌或未授权数据。结果未知时保留核对入口，不能提示已成功或已失败。

### 浏览器自动填充

- 输入框外观由完整控件负责。图标、输入区、显示密码按钮和尾部文案使用同一底色。复合控件内层输入框不单独绘制圆角、边框或焦点环。
- 沿用 [controls.css](src/components/ui/controls.css) 的 `--control-surface`、`--control-ink` 和 `--autofill-surface`。自定义焦点或错误阴影时保留自动填充的内层阴影。高对比度强制配色交给系统。
- 保留 username、current-password、new-password 等自动填充语义。不要以禁用密码管理器、延迟背景变化、切换只读状态等方式隐藏色块。
- 用[自动填充回归](e2e/autofill.spec.ts)对比手填和 Chromium 自动填充状态，包括聚焦、悬停、密码可见性切换、独立表单和校验错误。只用合成输入，不读取浏览器保存的密码。

## 3　编码入口

- 业务写入优先使用 [CommandForm、Input 与 Act](src/work/Forms.tsx)。业务规则通过 checks 以字段 name 为键传入，返回可执行的提示或 undefined。校验函数必须是无副作用的同步函数。
- 自定义表单使用 Form、FormInput、FormArea、[Select](src/components/ui/select.tsx) 和 [DateInput](src/components/ui/date-input.tsx)。Form 的 onSubmit 接收 HTMLFormElement。非提交按钮显式指定 type="button"。复合控件通过 useFieldIssue 将 check 绑定到真实的可聚焦控件，渲染 hint。非原生值变化后调用 edit，参考 Select。
- 独立写入按钮使用 [useAction](src/work/Session.tsx)，将 button 属性传给 [Button](src/components/ui/button.tsx)，在同一操作区渲染 notice，修正时调用 clear。弹窗关闭而操作宿主仍保留时调用 detach，让待核操作继续可见。
- 查询使用 [State](src/shared/ui.tsx)。局部提示用 Feedback 的 error、warning、info 或 success。按钮的 loading 与 failed 由实际命令状态驱动。不要在页面另设错误色、阴影或浮层层级。
- 有损操作调用 useConfirm 并等待返回值。只有明确确认后才写入。禁止用 alert、confirm、prompt 或浏览器原生校验气泡代替站内反馈。

### 表单写法

```tsx
<Form
  checks={{ share: value => Number(value) > 0 ? undefined : '分摊比例须大于 0' }}
  onSubmit={form => save(new FormData(form))}
>
  <Input name="share" label="分摊百分比" type="number" step="any" max={100} />
  <Button type="submit">登记分摊</Button>
</Form>
```

### 确认写法

```tsx
const ask = useConfirm()
async function withdraw() {
  const accepted = await ask({
    title: '撤回整批资料及补件？',
    detail: '相关条款和用途需要重新核实。',
    action: '确认撤回',
  })
  if (accepted) await withdrawBatch()
}
```

## 4　回归要求

运行 `npm run typecheck` 和 `npm run test:unit`。使用已构建的主应用跑 `npm run test:e2e -- feedback.spec.ts`，或在本机开发服务运行时使用 `SUNMAO_E2E_DEV=1 npm run test:e2e -- feedback.spec.ts`。

[源码检查](src/components/ui/feedback-rules.test.ts)覆盖业务 TSX 中直接使用原生表单、带 required 的原生输入框、手写 alert 角色及原生提示调用。[组件测试](src/components/ui/form.test.tsx)检查聚焦、复核、隐藏、重置和输入保留。[浏览器回归](e2e/feedback.spec.ts)检查键盘、原生事件、弹窗反馈、重复提交和确认取消。静态检查不能代替实操。新增控件或改变校验时还需检查 1024 和 1440 两档 PC 下的长文案、窄列、焦点、按钮位置以及无效请求是否真正被拦截。

## 5　编辑中的多阶段操作

- 保存草稿允许未填完的条目，须能识别草稿名称。保存新版本才核对全部必填条目和版本说明。错误定位到具体条目与控件。正文校验失败不清空输入。
- 文件接收、预览导入、应用到编辑稿、保存版本分别按实际结果提示。预览、解析和回执待核期间不允许提交被遮挡的旧正文。用户取消导入时恢复打开前的编辑内容，已接收原件仍可回查。
- 版本核对先取得正确基准。暂时读不到基准时，保留输入并在原位置重试。核权失效清除内容。收到冲突后展示服务器当前内容和本人输入，按用户选择更新基准。尚未明确解决的提交只能核对原请求。
- 由目录直接进入编辑或历史时返回目录，由阅读页进入时返回正在阅读的对象。从产品跳入保留产品视图。抽屉、弹窗和内层有损确认分别处理 Escape，恢复到原来的操作按钮。
