import { fieldsOf } from './catalog.ts'
import type { Row } from './content.ts'

type Section = { title: string; keys: string[] }
type Layout = { noun: string; identity: string[]; groups: Section[] }
function section(title: string, fields: string): Section {
  return { title, keys: fields.split(' ') }
}
function layout(noun: string, identity: string, ...groups: Section[]): Layout {
  return { noun, identity: identity.split(' '), groups }
}

// Order, wording and grouping belong to the editor. The catalog still owns the
// stored field names, required fields, import columns and comparison schema.
export const layouts: Record<string, Layout> = {
  '01.02': layout(
    '术语',
    '标准名 别名',
    section('术语定义', '标准名 别名 定义'),
    section('适用范围与出处', '范围 来源'),
    section('地方叫法', '地方名称 语义差异'),
  ),
  '01.03': layout(
    '对象',
    '对象 分类',
    section('业务对象', '对象 分类 定义 属性'),
    section('对象关系', '关系 目标对象 语义约束'),
    section('行为与状态', '角色 状态 事件 动作'),
  ),
  '01.04': layout(
    '案例',
    '问题 案例类型',
    section('问题与结论', '案例类型 核实状态 问题 结论'),
    section('业务情境', '范围 背景 处理'),
    section('核实材料', '证据 附件'),
  ),
  '02.01': layout(
    '字段',
    '表名 字段名',
    section('字段定义', '表名 字段名 类型 含义'),
    section('约束与取值', '主键 非空 唯一 默认值 枚举 索引'),
    section('表间关系', '外键 逻辑关系'),
    section('模型信息', '实体 方言'),
  ),
  '02.02': layout(
    '代码',
    '代码 名称',
    section('代码定义', '代码 名称 业务含义'),
    section('适用与替代', '范围 状态 替代值'),
  ),
  '02.03': layout(
    '映射',
    '源字段 目标字段',
    section('来源与目标', '源对象 目标对象 源字段 目标字段 源类型 目标类型'),
    section('转换规则', '方向 默认值 转换条件 转换说明 枚举'),
    section('差异核实', '核实状态 差异'),
  ),
  '02.04': layout(
    '检查项',
    '对象 条件',
    section('检查要求', '对象 检查范围 条件 预期'),
    section('执行条件', '统计时点 例外'),
    section('检查脚本', '脚本'),
  ),
  '03.03': layout(
    '规则',
    '规则编号 触发对象',
    section('判断与执行', '规则编号 优先级 触发对象 条件 动作'),
    section('例外与兜底', '禁止项 例外 未命中处理'),
    section('规则依据', '依据'),
  ),
  '03.04': layout(
    '页面状态',
    '页面 状态',
    section('页面与入口', '页面 状态 角色 入口'),
    section('交互行为', '字段 可见操作 跳转 反馈'),
    section('键盘与异常', '键盘 恢复'),
    section('原型说明', '原型'),
  ),
  '03.06': layout(
    '事件',
    '事件键 生产者',
    section('事件定义', '事件键 生产者 消费者 载荷'),
    section('投递与恢复', '顺序 去重 补偿 版本兼容'),
    section('消息样例', '样例'),
  ),
  '03.07': layout(
    '指标',
    '指标 环境',
    section('指标目标', '指标 环境 目标值 单位 定义'),
    section('适用条件', '范围 负载 统计窗口'),
    section('测量口径', '计算方法 例外'),
  ),
  '05.01': layout(
    '条款',
    '条款 触发点',
    section('工程约束', '适用工程 用途 条款 触发点 检查方法'),
    section('适用边界', '必须项 禁止项 例外'),
    section('检查与纠正', '反例 纠正办法'),
  ),
  '05.04': layout(
    '角色',
    '角色 用途',
    section('角色与职责', '角色 用途 职责 目标'),
    section('运行边界', '停止条件 人工接管'),
    section('知识与工具', '可用知识 工具 权限要求'),
  ),
  '05.05': layout(
    '提示词',
    '场景 用途',
    section('提示词正文', '场景 用途 指令'),
    section('输入与示例', '输入变量 默认值 示例'),
    section('输出约束', '输出格式 缺失信息处理'),
  ),
  '05.06': layout(
    '步骤',
    '步骤 角色',
    section('步骤定义', '步骤 角色 用途 依赖 动作'),
    section('输入与输出', '输入 输出'),
    section('分支与恢复', '分支 暂停 重试 人工确认'),
  ),
  '05.07': layout(
    '策略',
    '场景 知识范围',
    section('检索目标', '场景 用途 知识范围 缺证处理'),
    section('检索过程', '来源优先级 筛选 检索'),
    section('引用与示例', '引用格式 示例'),
  ),
  '05.08': layout(
    '接入项',
    '服务 工具',
    section('服务与工具', '服务 工具 服务版本 用途 操作用途'),
    section('资源与参数', '资源范围 参数映射'),
    section('操作边界', '确认点 限制'),
  ),
  '05.09': layout(
    '模型要求',
    '能力要求 用途',
    section('能力与输出', '用途 上下文上限 能力要求 输出结构'),
    section('参数与样例', '参数模板 示例'),
    section('校验和降级', '校验 降级条件'),
  ),
  '06.01': layout(
    '工具',
    '名称 入口',
    section('调用入口', '名称 入口 输入 输出'),
    section('依赖与兼容', '依赖 兼容'),
    section('错误处理', '错误 副作用'),
    section('调用样例', '样例'),
  ),
  '06.02': layout(
    '工具契约',
    '服务 工具',
    section('工具签名', '服务 工具 服务版本 参数签名 输出'),
    section('资源与权限', '资源 权限要求'),
    section('提示与调用', '提示模板 示例'),
  ),
  '06.03': layout(
    '组件',
    '组件 平台',
    section('公共接口', '组件 平台 接口'),
    section('扩展与依赖', '扩展点 依赖'),
    section('兼容性', '兼容矩阵 限制'),
    section('使用样例', '样例'),
  ),
  '06.04': layout(
    '模板',
    '目录 初始化入口',
    section('模板入口', '目录 初始化入口 变量 模板'),
    section('生成与升级', '生成内容 保留项 升级办法'),
    section('核对示例', '校验规则 样例'),
  ),
  '07.01': layout(
    '用例',
    '场景 角色',
    section('验收场景', '场景 角色 前置条件 输入'),
    section('步骤与预期', '操作步骤 预期结果'),
    section('判定与覆盖', '禁止结果 判定依据 覆盖能力'),
  ),
  '07.03': layout(
    '样本',
    '样本 初始状态',
    section('样本与时间线', '样本 脱敏依据 初始状态 事件序列'),
    section('验证范围', '预期关联 边界 模拟服务'),
  ),
  '07.04': layout(
    '任务',
    '任务 范围',
    section('评测任务', '任务 范围 输入 参考结果'),
    section('判定条件', '依据 反例 停止条件'),
  ),
  '07.05': layout(
    '判据',
    '判据 类型',
    section('评分规则', '判据 类型 权重 阈值 判断方法'),
    section('判定样例', '正例 反例'),
    section('复核与例外', '异常 复核办法'),
    section('判定脚本', '脚本'),
  ),
  '07.06': layout(
    '验证场景',
    '场景 时限',
    section('目标与断言', '场景 时限 负载模型 断言'),
    section('故障与恢复', '故障 恢复步骤'),
    section('数据采集', '采集窗口 采集方法'),
  ),
  '08.01': layout(
    '仓库',
    '仓库 模块路径',
    section('仓库与固定提交', '仓库 模块路径 完整提交号'),
    section('读取边界', '分支或标签 读取范围'),
  ),
  '08.02': layout(
    '构建任务',
    '源码固定点 工具链',
    section('构建定义', '源码固定点 工具链 构建步骤'),
    section('环境与产物', '环境条件 依赖锁 输出约定'),
  ),
  '08.03': layout(
    '制品',
    '制品 版本',
    section('制品身份', '制品 版本 摘要'),
    section('构建与获取', '平台 构建来源 依赖 取用方式'),
  ),
  '08.04': layout(
    '组件依赖',
    '组件 版本',
    section('组件与制品', '组件 版本 对应制品'),
    section('依赖与授权', '依赖链 许可证 来源'),
  ),
  '09.01': layout(
    '环境',
    '环境 版本范围',
    section('环境核查', '环境 版本范围 核查步骤'),
    section('接入条件', '外围服务 容量前提 必要权限'),
    section('分工与影响', '责任分工 受影响能力'),
  ),
  '09.02': layout(
    '参数',
    '参数 适用条件',
    section('配置参数', '参数 默认值 适用条件'),
    section('配置模板', '模板'),
    section('修改限制', '扩展点 禁改项 验证方法'),
  ),
  '09.03': layout(
    '迁移任务',
    '来源版本 目标版本',
    section('迁移路径', '来源版本 目标版本 执行顺序'),
    section('数据与批次', '批次 前置条件 数据映射'),
    section('校验与恢复', '核对 失败恢复 重入条件'),
    section('迁移脚本', '脚本'),
  ),
  '09.04': layout(
    '阶段',
    '阶段 责任角色',
    section('割接阶段', '阶段 责任角色 顺序 动作 健康检查'),
    section('部署资源', '制品清单 拓扑 依赖'),
    section('切换与停止', '切换 停止条件'),
  ),
  '09.05': layout(
    '升级路径',
    '来源版本 目标版本',
    section('升级与回退', '来源版本 目标版本 回退条件'),
    section('影响与准备', '兼容路径 影响项 备份要求'),
    section('恢复与验证', '回退基线 恢复方法 复测清单'),
  ),
  '09.06': layout(
    '告警',
    '信号 升级',
    section('信号与处置', '信号 检查入口 告警条件 处置'),
    section('影响与恢复', '影响 升级 恢复确认'),
    section('日志样例', '日志样例'),
  ),
}

export function rowLabel(type: string, row: Row) {
  const labels = layouts[type]!.identity.map((k) => row[k]?.trim())
  return labels
    .filter(Boolean)
    .join(['02.03', '09.03', '09.05'].includes(type) ? ' → ' : ' · ')
    .slice(0, 80)
}

const code = new Set(
  '载荷 脚本 日志样例 摘要 完整提交号 源码固定点 参数模板 输出结构 参数签名 模板 提示模板 事件序列'.split(' '),
)
const text = new Set(
  '定义 语义差异 语义约束 问题 结论 背景 处理 条件 预期 转换说明 转换条件 例外 动作 未命中处理 反馈 恢复 原型 样例 计算方法 条款 检查方法 纠正办法 职责 人工接管 指令 示例 缺失信息处理 缺证处理 操作用途 参数映射 能力要求 校验 步骤说明 操作步骤 预期结果 参考结果 判断方法 断言 构建步骤 核查步骤 适用条件 验证方法 执行顺序 失败恢复 健康检查 回退条件 恢复方法 复测清单 处置 告警条件'.split(
    ' ',
  ),
)
export function editorKind(type: string, key: string) {
  if (code.has(key) || (type === '05.05' && key === '默认值')) return 'code'
  if (text.has(key) || (['07.04', '06.01', '05.06'].includes(type) && ['输入', '输出'].includes(key)))
    return 'text'
  return 'short'
}

const examples: Record<string, string> = {
  源码固定点: '仓库标识与固定提交号',
  完整提交号: '40 或 64 位十六进制提交号',
  摘要: '64 位 SHA-256 摘要，可带 sha256: 前缀',
  外键: '例如 family_group.id',
  逻辑关系: '关联表名.字段名',
  规则编号: '例如 R-001',
  优先级: '非负整数',
  来源版本: '例如 1.0.0',
  目标版本: '例如 1.1.0',
  事件键: '例如 member.added',
  载荷: '填写消息结构或 JSON 示例',
  事件序列: '每行一个事件，按发生顺序填写',
  指令: '使用 {{变量名}} 标记需要替换的内容',
  输入变量: '列出变量名及其含义',
  分支或标签: '用于定位，实际版本以提交号为准',
  模块路径: '仓库内的相对路径',
  脚本: '粘贴脚本文本，仅保存，不执行',
  阈值: '填写数值及判定条件',
  未命中处理: '未匹配任何规则时如何处理',
  停止条件: '出现什么情况时结束',
  回退条件: '触发回退的指标或现象',
  预期结果: '说明如何判断操作成功',
  核查步骤: '按执行顺序逐行填写',
  禁止结果: '明确不能出现的行为',
  适用条件: '填写适用环境和前提',
}
export function fieldHint(type: string, key: string) {
  if (type === '05.05' && ['默认值', '示例'].includes(key)) return 'JSON 对象，例如 {"地区":"A 省"}'
  if (type === '02.01' && key === '类型') return '例如 bigint、varchar(64)'
  return examples[key]
}

// Unexpected future columns must remain reachable until their layout is defined.
export function sectionsOf(type: string) {
  const groups = layouts[type]!.groups
  const known = new Set(groups.flatMap((g) => g.keys))
  const missing = fieldsOf(type).filter((key) => !known.has(key))
  return missing.length ? [...groups, section('其他字段', missing.join(' '))] : groups
}
