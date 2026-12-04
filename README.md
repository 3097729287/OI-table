# OI-table

OI-table 是面向 OI、ICPC 和日常算法练习的桌面工作台。可以在同一个窗口里浏览题库、阅读题面与题解、编写 C++ 或 Python，并用自定义输入在本机运行和调试。

## 主要功能

- **导入和更新题库**。从文件夹或 ZIP 批量导入，也可以从自建题库服务器下载。客户端会检查前置题包和最低版本，并按依赖顺序安装。
- **浏览归档和标签**。按比赛归档或算法标签找题，可跨题库汇总，也可只浏览某个题库。支持按标题或题目 ID 搜索，列表在同一题库内按数字题号升序排列。
- **阅读题面和题解**。支持 Markdown、LaTeX 公式和多篇题解。题面与题解可提供简体中文和英文，内容语言可单独切换。
- **编写、运行和调试代码**。题面、编辑器和运行结果可分屏查看。C++ 与 Python 草稿按题分别保存，支持自定义标准输入、查看运行结果，以及通过断点和变量面板调试代码。
- **收藏和题目版本**。可把一道题加入多个收藏分组。更新题包时会保留题目身份和已保存的版本，收藏仍指向同一道题。

## 快速开始

从源码运行需要 Node.js 22.18 或更高版本及 Rust 工具链。Windows 开发环境还需要 Microsoft C++ Build Tools 和 WebView2。各平台的环境配置见 [Tauri 2 环境要求](https://v2.tauri.app/start/prerequisites/)。

```powershell
npm install
npm run tauri dev
```

启动后，打开「设置 → 数据 → 题库管理 → 导入题包」，选中仓库的 `examples/problem-libraries` 目录即可整批导入四个示例包。回到「题库」或「归档」打开一道题，在「测试输入」填入样例，再点击「本地运行」。见[示例题包说明](examples/problem-libraries/README.md)。

运行 C++ 需要 `g++` 或 `clang++`，调试 C++ 另需 GDB。运行和调试 Python 需要 Python 3。在「设置 → 运行与调试」可以检查本机工具链。

如需在线分发题包，可以运行项目附带的 FastAPI 服务，在管理页面发布 ZIP。然后在桌面端的「设置 → 题库服务器」填写服务地址，进入「设置 → 数据 → 下载题库」。见[服务部署和发布说明](server/README.md)。

## 开发与测试

桌面应用使用 Tauri、Rust 和 SQLite，前端使用 React、TypeScript 和 Vite。题包由 JSON 清单与 Markdown 文件组成。

开发
```powershell
npm run tauri dev
```

测试
```powershell
npm test
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

桌面开发和打包会从 `src-tauri/app-icon.svg` 自动生成图标。单独运行 Rust 测试前，可用 `npm run icon` 生成 `src-tauri/icons/`。

## 项目文档

- [题库使用、历史和数据库结构](docs/problem-library.md)
- [题包编写与发布](docs/problem-library-curation-guide.md)
- [工作台、主题与交互设计](docs/workbench-design.md)

## 许可证

[MIT](LICENSE)
