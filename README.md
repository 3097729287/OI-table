# OI-table

主窗口、设置窗口和业务视图的开发规划遵循[全局界面与首页工作台设计约定](docs/workbench-design.md)，其中包含视觉风格、动效参数、自定义主题的修改入口和验收场景。

题包的目录、清单和发布步骤见[题库编写说明（第 1 版）](docs/problem-library-curation-guide.md)。

首次启动或打包前，用本地的正方形 PNG 或 SVG 生成图标。

```powershell
npm run icon -- "D:/设计/app-icon.png"
```

生成文件位于 `src-tauri/icons/`。

## 运行测试

使用 Node.js 22.18 或更高版本运行 `npm test`，验证前端的状态转换、拖拽计算与断点映射。使用 `cargo test --manifest-path src-tauri/Cargo.toml --lib` 运行 Rust 单元测试。
