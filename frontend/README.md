# PC 工作台

[仓库首页](../README.md) · [本机开发指南](../dev/README.md)

应用使用 React、TypeScript、Vite 和 TanStack Router、Query、Table。使用 Node.js 24 与 npm，在本目录执行以下命令。

```sh
npm ci
npm run dev
```

打开 [首页](http://127.0.0.1:15173/) 或[固定地址示例](http://127.0.0.1:15173/products/p-1/releases/r2)。当前只验证定位参数与服务状态。标识不完整时显示地址错误，不能据此读取业务内容。

## 验证与预览

```sh
npm run typecheck
npm run test:unit
npm run build
npx playwright install chromium
npm run test:e2e
npm run preview
```

构建产物位于 `dist/`。预览使用本机 14173 端口，端到端测试独立使用 14174 端口。浏览器测试使用受控响应，实际依赖连接须另行验证。用 Ctrl+C 结束预览。
