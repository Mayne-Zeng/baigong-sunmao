# 本机开发指南

[仓库首页](../README.md) · [前端构建与测试](../frontend/README.md)

只体验合成业务可直接使用终端二的命令，按[前端说明](../frontend/README.md)登录。联调诊断探针时，前端和后端在宿主机运行，Docker 只运行独立的开发依赖。请使用本机生成的凭据，避免使用已有环境的账号或数据。

## 统一异常

新增业务接口、调整校验或失败恢复时，按[统一异常规则和领域目录](problems/README.md)登记原因及适用操作。运行 `python3 -B dev/check-problems.py` 和 `python3 -B dev/test-problems.py` 核对定义、生成结果和反例。真实身份联验会重复这两项检查。

## 启动

从仓库根目录开始。使用 JDK 25、Maven 3.9、Node.js 24、npm、连接本机 Unix socket 的 Docker 与 Compose，并准备 shasum 和 openssl。首次构建要能解析 Maven、npm 和容器镜像。

**终端一　构建后端，启动本地依赖和应用**

```sh
mvn -f backend/pom.xml clean verify
./dev/deps.sh up
./dev/backend.sh
```

**终端二　启动 PC 端**

```sh
cd frontend
npm ci
npm run dev
```

打开 [工作台首页](http://127.0.0.1:15173/)。可用[固定版本地址样例](http://127.0.0.1:15173/products/p-1/releases/r2)核对刷新和后退。标识只接受 1–160 位英文字母、数字、点、下划线和短横线，首位限字母或数字。不要在地址中放正文、凭据或个人信息。

**停机**　先在两个终端分别按 Ctrl+C，再从仓库根目录执行 `./dev/deps.sh down`。这会移除当前工作区的开发容器和网络，保留命名卷及本机凭据。只重启应用时无需停止依赖。端口已占用时先确认归属，不要停止其他工作区的进程。

## 环境与诊断

| 对象 | 本机端口 | 说明 |
| --- | ---: | --- |
| Vite | 15173 | 本机内存适配器处理 /api/v1/。/internal/ 及其他 /api/ 和 /mcp 转发后端。构建预览 14173，Playwright 使用 14174 |
| Spring Boot | 18080 | 默认提供存活、就绪探针。本地账号模式另行启用 |
| PostgreSQL | 15432 | 本地开发库 sunmao_dev，17 系列，空库即可验证 |
| Redis | 16379 | 本地 7 系列，仅做连通性验证 |

[开发依赖脚本](deps.sh)按当前 dev 目录的物理路径生成独立项目名。首次启动生成随机本机口令，保存在不纳入 Git 的私有 `.local/` 目录内。容器和卷按工作区标注归属，端口仅绑定回环。不要共享、提交或直接移走凭据目录。换工作区或凭据与卷不匹配时，先确认原卷和原凭据的归属，保留现场。镜像摘要见 [compose.yaml](compose.yaml)，开发版本不约束生产版本。

```sh
./dev/deps.sh status
./dev/deps.sh check
curl -i http://127.0.0.1:18080/internal/health/live
curl -i http://127.0.0.1:18080/internal/health/ready
```

- `live` 返回 200 表示进程可响应。就绪状态由 `ready` 单独给出。
- 仅 [backend.sh](backend.sh) 显式启用 local 配置并注入凭据。未选择 local 或同时选择其他配置时不接入本地依赖，返回 503 UNCONFIGURED。单独选择 local 却缺少凭据时拒绝启动。
- 只读 SQL 和 Redis PING 都成功时返回 200 UP。任一连接不可用时返回 503 DOWN。恢复依赖后点“重新检查”，或等待页面下一次检查。后端未启动时，服务状态页显示连接失败。
- `assistant` 当前固定为 UNAVAILABLE。上游尚未接入。不会返回模拟运行业务结果。

## 复跑验证

隔离验证使用本机 Docker。脚本先读取当前上下文的 Unix socket，端点为远程地址或与 `DOCKER_HOST` 冲突时终止。容器的启动、检查及清理固定到同一端点。运行 `python3 -B dev/test-local-docker.py` 可在不启动容器的情况下复核这一约束。

```sh
mvn -f backend/pom.xml -pl sunmao-business -am clean verify
mvn -f backend/pom.xml clean verify dependency:tree
cd frontend
npm ci
npm run typecheck
npm run test:unit
npm run build
npx playwright install chromium
npm run test:e2e
```

浏览器测试使用构建后的静态包和受控响应。与真实依赖联调时按上面的启动顺序运行。开发机保留独立前后端构建产物，不在启动脚本中安装或替换上游，也不自动创建业务表。

<a id="identity"></a>

## 本地账号服务与验收

**一键隔离验证。** 先完成上文的 Maven 构建、前端 npm ci 和 Playwright Chromium 安装。停止本工作区已启动的 Vite 开发进程，使用 Python 3.10 以上版本从仓库根执行。命令只创建临时数据库容器与合成人员，使用随机回环端口，结束后清理测试容器。使用命名卷的日常演示环境不参与。

```sh
mvn -ntp -f backend/pom.xml clean verify
python3 -B dev/verify-identity.py
```

[验证程序](verify-identity.py)对空库运行 Flyway，验证一次性开通、两个节点、真实命令与审计事务、角色限制、备份回读和[主入口浏览器操作](../frontend/identity/verify.mjs)。设置 SUNMAO_SCREENSHOTS 为已存在的私有目录可留存合成界面。权限与任务验证使用相同的服务端核验方法，后续具体工程授权、业务权属和任务依据仍须单独核对。

### 手工启动独立开发环境

使用专用 PostgreSQL 17 空库，绑定回环。预先创建独立运行角色 sunmao_identity，仅允许登录目标库，不赋建库、建表或管理权限。迁移所有者单独管理 schema 和 Flyway 历史。不要复用样本账号、默认口令或已有业务库。

| 变量 | 由谁提供 |
| --- | --- |
| SUNMAO_IDENTITY_PORT、SUNMAO_IDENTITY_DB | 专用回环数据库端口及库名 |
| SUNMAO_MIGRATOR、SUNMAO_MIGRATOR_PASSWORD | 仅在离线迁移或校验命令中提供迁移所有者及口令 |
| SUNMAO_IDENTITY_PASSWORD | 运行角色的数据库口令 |
| SUNMAO_ORG、SUNMAO_DEPLOYMENT、SUNMAO_IDENTITY_DIR | 组织正整数、部署 UUID 和独立于数据库备份的私有共享目录绝对路径。每个组织和部署单独配置 |
| SUNMAO_OPERATOR、SUNMAO_INITIAL_LOGIN、SUNMAO_INITIAL_NAME、SUNMAO_INITIAL_PASSWORD | 仅首次开通时提供首位管理员本人的受控人员编号、登录名、姓名和随机初始密码，由获授权的本人执行 |
| SUNMAO_LOOPBACK_HTTP | 默认 Cookie 要求 HTTPS。仅在全程回环的开发验证中设为 true，允许 HTTP |

1. 获授权的部署人查独立开通台账，确认全新部署后建立权限 0700 的持久目录，独占创建文件 permit，内容为该部署 UUID。独立记录签发与开通结果。机器重启、切换、升级或恢复均不可重新发放许可。多进程必须共享同一个支持持久原子替换的目录。禁止从旧库还原目录。
2. 分步骤注入各自变量。以下命令按顺序在仓库根执行。只给离线迁移进程提供所有者凭据。初始化会消耗许可，首次管理人为个人账号，预置入口默认关闭，没有网页认领入口。运行服务前撤下初始凭据和迁移变量。不要将口令放在命令行、配置样本、终端输出或 Git 内。

```sh
jar=backend/sunmao-app/target/sunmao-app-0.1.0-SNAPSHOT.jar
java -jar "$jar" identity-migrate
java -jar "$jar" identity-validate
unset SUNMAO_MIGRATOR SUNMAO_MIGRATOR_PASSWORD
java -jar "$jar" identity-init
unset SUNMAO_OPERATOR SUNMAO_INITIAL_LOGIN SUNMAO_INITIAL_NAME SUNMAO_INITIAL_PASSWORD
java -jar "$jar" --spring.profiles.active=identity
```

3. 在 frontend 目录执行 `npm run dev -- --mode identity`。核对页面显示「本地账号服务」。登录后首先改密。设置 → 工作台配置控制预置入口。具名决定由当前管理员为目标及序号登记，角色只在授予的范围有效。系统管理权不附带业务原文权限。操作结果不明先查原命令，凭据类操作按当前状态复核，改密丢响应后用新密码重新登录。演示模式的复位、目录同步和其他业务操作不进入该服务。
4. 登录服务是否可用以同源 GET /api/v1/session 为准，响应不得转存。I00 依赖探针仍独立报告 local 配置的 PostgreSQL 与 Redis，本模式不使用这组配置。正常停机用 Ctrl+C，保留数据库、授权历史和目录。退回探针版时停身份服务并停止入口流量，不删表、不自动切换数据源。

### 产品与能力联验

在仓库根目录运行。先完成 Maven 构建和前端 npm ci。复用身份联验的临时 PostgreSQL、两个独立服务和合成账号，浏览器只访问 identity 构建预览。脚本在退出时停止服务并清理临时容器。

```sh
npm --prefix frontend run build -- --mode identity --outDir dist-identity
python3 -B dev/verify-product.py
```

默认从空库执行。设置 SUNMAO_PRODUCT_DEV=1 可改用相同模式的开发入口。另可将 SUNMAO_V1_JAR 指向从 M01 提交 bde56fe 构建的本地应用包，先按旧版初始化，再升级、校验并用旧服务回读。SUNMAO_SCREENSHOTS 可指向已存在的私有目录。发布历史和无版本产品来自临时库前置数据。脚本没有发布接口，不向现有验收库写入。

V2 只由离线 identity-migrate 追加产品表、授权和保护触发器，运行节点自身不会建表。升级前保留原库和库外恢复记录，停止旧服务，验证通过再启用。若升级或接线失败，先停写核对库外位置、待核和原命令，保留草稿及审计。旧服务仅可隔离回读，不能接管产品写入或执行账号注销。移交责任后再注销账号。

产品收权、本人退出及移交失败进入待核时，继续封锁该产品草稿。使用下面的离线核销流程，核对原负责人、目标账号、产品序和原操作，复核人须为双方以外的个人管理员。原序或目标资格不再成立时保持关闭，不能手动解除限制。核销按原目标落实移交或收权，保留原待核和复核依据。没有申请人或接任人选择权的系统管理员不会因此获得产品维护权。

### 账号、角色与升级

工作台为新使用人分配内部标识。创建命令 ownerRef 取 new，关联已有人员时取同组织、已启用的来源账号公开号，重置时取目标账号公开号。由服务端在事务中解析原归属。不可提交自由填写的人员编号。个人资料和名单中显示姓名，关联账号不能绕开同人操作限制。

账号授权沿用 POST /api/v1/people/{personId}/roles、强 If-Match、Idempotency-Key 和 grantRole 原键回查。整体保存提交 systemRole（admin 或 member）、businessRoles（product 和 project 的无重复数组）、reason 和 confirmed。收窄时用户明确确认。一次保存只推进一次目标账号版本，变更的每项职责分别留依据，成功审计与结果同时提交。失败时同批新增不生效，拟撤的每项权限分别待核。未全部核清前不得再次赋权或注销。已停用的账号只能收回已有职责，确认收回后仍保持停用。旧版联动撤销过的职责若有单独待核，也须按各自记录核实。

沿用 V1 的多行授权关系。旧 admin 和 member 决定系统管理权，仅有 product 或 project 的使用人默认系统普通成员并保留对应业务角色。停用旧的全局 writer 与 reviewer，包括旧接口和未使用决定，保留历史事件及回执，不自动转换为任何产品或项目权限。升级时同时切换前后端，退出旧客户端后再开始验收。不得将旧程序直接连回现行库恢复旧权限。

### 限制失败与恢复

限制写入在数据库提交前同步推进库外记录。成功审计失败时撤回业务操作，同一锁内登记 audit_hold，持续阻断对应范围。库外存储无法写入时，待核可能仅保存在数据库中。恢复更早的备份前须用独立记录核清故障窗口内的全部限制，即使标志匹配也不能直接恢复使用。缺少现行记录、库外 current 与 iam_checkpoint 不匹配或无法确认提交时，停受影响服务并保留两端快照。用独立开通台账、原操作追踪号、成功审计、失败记录和命令回执逐项核对，未确认前禁止重新放行。仅恢复与现行记录匹配并经过核实的版本，重新 validate 并验证首位管理员、口令周期、会话和受限范围。标志超前、未决限制的处置须单独授权并离线核对，禁止改回旧标志、清空限制或重跑开通命令。

### 离线核实待核限制

只在部署负责人已核实待核记录、原操作与独立批准依据，且两端恢复位置相符时使用。停掉该部署所有服务进程，在受控终端向离线命令提供同一部署的变量和迁移所有者凭据。SUNMAO_HOLD_REF 取 iam.audit_hold 的 public_id，SUNMAO_REVIEW_REF 为独立核查记录号，SUNMAO_REVIEW_LOGIN 和 SUNMAO_REVIEW_PASSWORD 为具名个人管理员登录信息，禁止写入命令行。账号停用和角色撤回须由目标账号之外的有权管理员核实。仅落实会话退出时允许管理员核实自己的退出，操作只终止原会话。

```sh
java -jar "$jar" identity-resolve
unset SUNMAO_MIGRATOR SUNMAO_MIGRATOR_PASSWORD SUNMAO_REVIEW_LOGIN SUNMAO_REVIEW_PASSWORD
```

命令将限制落实后才标记已核。账号管理失败一律先停用并结束旧会话，后续如需启用、重置或注销，按新版本另行办理。入口关闭、会话退出和撤权分别落实关闭、终止与撤回。原始待核和追加的核实审计均保留。普通运行角色无核销写权。重复核实被拒绝。核对实际限制、audit_resolution 对应的成功审计与恢复位置后再启动，确认旧访问未恢复。任何一步不确定时保持停用，转独立核查。

### 本地原件与修订

使用上文的账号服务和离线迁移流程，先停旧服务，保留数据库与库外核对点，升级到 V3，执行 validate。该迁移只增加资产表及约束，无旧应用数据回填。未配置原件卷时保留账号和产品能力。开发服务器需支持安全目录句柄和目录刷盘。

| 配置项 | 取值 |
| --- | --- |
| SUNMAO_ASSET_DIR | 主卷独立挂载点的真实绝对路径。不可使用符号链接、普通目录或应用安装目录 |
| SUNMAO_ASSET_SOURCE | 受信挂载来源，如管理员核对的设备名，须与 Java FileStore 的 name 一致 |
| SUNMAO_ASSET_ID | 预先签发的卷 UUID，与卷根部只读标记文件 .sunmao-volume 一致 |
| SUNMAO_REPLICA_DIR、SUNMAO_REPLICA_SOURCE、SUNMAO_REPLICA_ID | 可选。单独提供另一独立卷的同组配置，两个来源和卷号必须不同 |

挂载、核对来源和首次写入标记由开发环境维护者负责。为每个部署单独建卷，限制目录和文件仅运行账号可读写。两个节点必须指向相同的卷。配置与标记分开保管，重启不能从当前目录自动推导预期身份。不要为消除错挂告警重写标记。设备名变化时停写，核对真实卷、标记、库卷清单及当前授权后再调整来源。

在主入口的「资产中心」登记产品原件。指定产品成员可读封存原件、维护自己的贡献。负责人和协作者可维护全部本产品自有原件、登记或取消产品公共范围。每次保存先保留原工作稿对应的完整清单。封存后修改从新稿开始，已封存的正文、附件及依赖不再变化。检索直接检查最新封存目录及正文，失联时排除不可取件的记录。工作稿不能成为发布依据。当前编辑器接受非空 UTF-8 文本，完整清单的内容合计不超过 4 MiB，路径不超过 180 个字符，技能须带根目录 SKILL.md。脚本按文本保留，服务器不执行脚本。

**存放和恢复。** 来源身份为组织、local 和首次清单号。存放位置独立于来源。在最新封存修订的「登记与存放」中明确建立本地第二位置，服务检查主卷并将整份清单所需文件写入第二卷，逐件复读后登记。已有同名文件只有内容相同才可复用。原位置失效时，仅可用该修订已登记、仍有权且完整匹配的第二位置。第二卷不是可编辑原件。卷失联、错挂或无法确认写入时停止相关操作，保留两卷和命令记录。恢复前核查库外检查点、原键、清单、摘要和授权。孤立文件不得因同名自动登记，不在线清理。V2 只用于隔离回读，不接管现行写入。AiAsset 联查、外部取件许可及版本用途另行接入。

**本地服务映射。** 使用现有会话、CSRF、幂等键、强 If-Match 和四字段错误。下列路径相对 /api/v1。写命令成功按原作用域返回 id、seq、operationId、state、scope、traceId，使用 commands/lookup 查本人原键。回执不存正文。

| 操作 | 定位与返回 |
| --- | --- |
| assets、searchAssets | GET assets 用 filterRef，POST assets/search 用 scopeRef 和 term。默认 workspace，仅返回当前有权且能核实的原件，unavailable 提示部分失联 |
| stageFile、prepareManifest | POST files 的查询参数和 POST asset-manifests 的请求体都带 productId 与 assetId。首次登记预分配原件 UUID。文件返回 fileRef、size、scan 和 digest，清单返回 manifestRef 与 digest。各步使用可恢复的独立子键 |
| registerAsset | POST assets 用产品、名称、类别、来源清单和固定依赖登记。同次登记为公共时须核产品序及维护权 |
| asset、revision、readOriginal | GET assets/{id}、其下 revisions/{revision} 和 original。明细读指定修订，原件返回经核实的整套文本。产品目录只列最新封存件 |
| readFile、fileContent | GET files/{fileRef} 和 content，须同时给出 assetId 和 revision。offset 为 UTF-16 位置，按返回的 nextOffset 继续 |
| newAssetDraft、assetDraft、editAssetDraft | POST assets/{id}/drafts 核原件序。GET 或 POST asset-drafts/{draftId} 按独立稿号读取、按稿序保存或恢复 |
| revise | POST assets/{id}/revisions 同时核原件序、工作稿序、清单及基版依赖。回执保留固定 revision 和 digest |
| lookupExternal、addLocation | POST external-assets/resolve 在本地模式只按 assetId 与 revision 核对已登记的第二卷。POST assets/{id}/locations 仅接受 local 与指定修订及清单摘要。均不联网 |
| listPublic | POST products/{id}/public-assets 按产品序追加指定资产的登记或取消决定。依据为本次审计追踪号 |

**隔离联验。** 在 macOS 准备 Docker、JDK 25、Node 24 和 Playwright Chromium。以下命令使用合成账号、一次性 PostgreSQL 和两个独立挂载的 APFS 稀疏映像，正常结束后卸载并清理本次测试资源。开发机不支持挂载时不得改用临时目录模拟。SUNMAO_V2_JAR 可指向 004e58b72 构建的旧应用包验证升级与旧读。SUNMAO_PRODUCT_DEV=1 使用开发入口，SUNMAO_SCREENSHOTS 可指向私有证据目录。

```sh
mvn -ntp -f backend/pom.xml clean verify
npm --prefix frontend ci
npm --prefix frontend run build -- --mode identity --outDir dist-identity
SUNMAO_ASSET_UI=1 python3 -B dev/verify-assets.py
```

## 九类个人资产

V4 在已有账号和本地卷基础上增加独立的资产、原始资料、不可变保存点、来源、依赖与副本记录，保留 V3 产品原件及权限。使用上述隔离联验时，SUNMAO_V2_JAR 可指向 V2 迁移基线的应用包。另将 SUNMAO_V3_JAR 指向 d908995 或 514cf47 的应用包，会先在另一套隔离环境用旧程序创建产品、原件、两个正式版本、草稿和副本，升级后验证新旧程序权限、回退写稿与新程序读回。请使用全新数据库和卷验证，未自动迁移任何既有资产。

| 账号模式辅助接口 | 用途 |
| --- | --- |
| GET /library、/library/{id}、/library/{id}/points/{key} | 核当前组织与本人，列目录、历史、指定保存点。保存次序 key 包括草稿，正式版号 version 仅在保存新版本时产生 |
| POST /library、/library/{id}/points | 首次创建和后续保存。提交类型、名称、用途、内容、依赖、是否保存正式版和说明。后续提交带原始 If-Match，保留全部旧内容 |
| POST /library/sources、GET /library/sources、GET /library/sources/{id} | 原件先独立接收。原始字节按 Base64 封装，仅受控卷持有正文。可读取摘要、下载、重试导入。ZIP 可加 unpack=true 检查普通文件，不写本机解包路径 |
| POST /library/{id}/copies | 校验并复制整份正式版本及其全部原件，按固定保存点和卷记录。原件与业务正文分别核摘要 |

路径前缀为 /api/v1。写入均带 CSRF 与 Idempotency-Key。提交结果未知先按同一 scope、operationId 和 key 查 commands/lookup。重复发送限定为原键原文。原件单份最多 12 MiB，每份资产至多 100 个文件，关联原始资料合计不超过 24 MiB，序列化编辑内容上限 4 MiB。同一份资产中的 ZIP 合计展开最多 100 个普通文件、12 MiB。结构化编辑每表最多 2,000 行。二进制须重新上传。未支持的格式可保留和下载原件，导入或高级预览失败不影响原始资料。

[逐型服务检查](verify-library.py)以合成首版和二版测试所有分类，覆盖异文重放、来源隔离、双节点、并发、版本冻结、复制失败及恢复。设置 SUNMAO_ASSET_UI=1 时还会执行[主入口检查](../frontend/identity/library.mjs)，覆盖多窗口编辑、导入、丢响应恢复和 50 型阅读、编辑、历史路由。前端需 Node.js 24 和安装完毕的依赖。旧产品与演练保留独立回归。

## 后台任务中断恢复联验

B04 目前可单独验证原请求恢复。默认应用仍关闭智能体执行。测试使用受控任务、独立的 PostgreSQL 17 和合成结果，不调用模型。运行前准备 JDK 25、Python 3、Docker 及 [AgentScope Java 候选源码](https://github.com/agentscope-ai/agentscope-java/tree/653e23a98a704c3dd2c2b6628e0c3ea788edf285)。将下方变量指向该提交解压后的源目录。保留现有上游目录。

```sh
mvn -ntp -f backend/pom.xml clean verify
python3 -B dev/verify-durable.py "$AGENTSCOPE_21_SOURCE"
```

脚本按固定摘要核对 Durable Runtime 和 JDBC 源文件及协议，再单独编译可选适配器。依赖版本和摘要见 [libraries.sha256](durable/libraries.sha256)。优先读取本地 Maven 库和 `.local/durable-probe`，缺少的依赖取自 Maven Central。提前准备好依赖和 postgres:17-alpine 镜像后可以加 `--offline`。数据库只映射回环地址上的临时端口，退出时清理本次容器。

前两次 JVM 分别在受理后、业务写回前强退，第三次必须以相同运行号和受理号恢复，确认提交、执行、结果写入各一次。还会检查独立子作业取消失败及重启补停、旧轮隔离、撤权以及原受理号下排队输入被改写。业务请求、权限和结果写入由[隔离夹具](durable/Probe.java)提供。该测试不开启 PC 会话或线上模型。

### 三段版号

V5 在个人正式保存点和产品原件修订各记录一个可选变更级别，草稿不编号。按不可变正式序列生成 versionLabel，版本键、链接、固定引用、并发字段和命令回执保持原协议。首版为 V1.0.0。新增正式版可传 changeKind 为 major、feature 或 patch。省略时按功能升级兼容旧写入。旧产品套餐标签保留，数值相同的两段与三段标签不可重复。

升级只针对明确获准的实例。先停写、核实组织及部署、备份库和库外核对点、验证独立恢复。按原 identity-migrate 和 identity-validate 操作。若旧标签存在数值别名冲突，迁移会拒绝，不自动改名。校验升级前后所有原列、文件校验值及既有权限。回退须先停止新写入，保留新库及文件，使用同版本备份应用进行已验证的兼容回读，禁止覆盖升级后的新数据。

在隔离开发环境先构建当前后端和账号模式前端。以 SUNMAO_V4_JAR 指向 68ba5c5 构建的旧包，以 SUNMAO_ASSET_UI=1 执行 python3 -B dev/verify-assets.py。另跑 python3 -B dev/verify-product.py，验证产品首版、继承、判重及旧链接。V3 升级路径仍可单独指定 SUNMAO_V3_JAR。
