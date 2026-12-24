# 本机开发指南

[仓库首页](../README.md) · [前端构建与测试](../frontend/README.md)

只体验合成业务可直接使用终端二的命令，按[前端说明](../frontend/README.md)登录。联调诊断探针时，前端和后端在宿主机运行，Docker 只运行独立的开发依赖。请使用本机生成的凭据，避免使用已有环境的账号或数据。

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
| Spring Boot | 18080 | 只提供内部存活、就绪两个 GET 探针 |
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
