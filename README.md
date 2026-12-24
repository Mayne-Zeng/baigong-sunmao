# 百工·榫卯

面向 PC 的产品标准与资产工作台。目标是让产品团队按版本组织标准与工程资产，让项目团队在原任务中使用固定版本，并将核实过的改进带回后续版本。

## 当前能力

PC 主应用支持从个人稿、产品准入和资料核对到版本发布，也可以进入项目查用固定版本、确认回传，并在运营页跟踪采纳与复用。账号、原件、模型输出和外部核证均使用本机合成数据。后端当前提供服务与依赖探针。

| 目录 | 内容 |
| --- | --- |
| [frontend](frontend/README.md) | React、TypeScript、Vite 的 PC 应用，包含组件与浏览器测试 |
| [backend](backend/pom.xml) | JDK 25 与 Spring Boot 应用。业务、智能体适配、启动装配分为三个 Maven 模块，生成一个可执行 JAR |
| [dev](dev/README.md) | 独立的本机 PostgreSQL 和 Redis 开发环境，以及后端启动脚本 |

## 快速体验

使用 Node.js 24 和 npm。在仓库根目录执行以下命令即可查看页面。首次启动在仓库根目录的 `.local/sunmao-login.json` 生成本机演示初始密码。登录页默认填入管理员 `admin`，核对产品流程时请用 `product` 登录。不需要启动后端。

```sh
cd frontend
npm ci
npm run dev
```

在浏览器打开 [PC 工作台](http://127.0.0.1:15173/)。完整启动方式、依赖检查与停机步骤见[本机开发指南](dev/README.md)。

## 构建与测试

工程命名空间以 `cn.mayne` 为根。榫卯的 Maven `groupId` 和 Java 根包统一为 `cn.mayne.sunmao`。

使用 JDK 25 和 Maven 3.9，在仓库根目录验证业务模块与应用装配。

```sh
mvn -f backend/pom.xml -pl sunmao-business -am clean verify
mvn -f backend/pom.xml clean verify
```

[前端验证命令](frontend/README.md)覆盖类型、组件交互、构建和 PC 浏览器回归。仓库不含真实业务数据、访问凭据或第三方源码镜像。
