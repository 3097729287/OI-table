# OI-table 云端题库

FastAPI 服务位于 `server/`。接口沿用桌面题包的字段与版本约定。服务为每个题包保存可独立下载的 ZIP 和 `metadata.json`，启动时从磁盘恢复内存索引。

## 运行

从 `server/` 目录安装依赖。如果还没有 `.env`，复制 `.env.example`，然后填写管理员令牌。

```powershell
python -m pip install -r requirements.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
python run.py
```

也可以在仓库根目录运行 `python server/run.py`。

| `.env` 字段 | 用途 |
| --- | --- |
| `OI_LIBRARY_ADMIN_TOKEN` | 登录和管理接口使用的管理员令牌，必填。 |
| `OI_LIBRARY_HOST` | 监听 IP，默认 `127.0.0.1`。 |
| `OI_LIBRARY_PORT` | 监听端口，默认 `8080`。 |
| `OI_LIBRARY_DATA_DIR` | 存储目录，默认 `data`，相对路径以 `server/` 为基准。 |

同名进程环境变量可覆盖 `.env`，实际 `.env` 由 Git 忽略。每个数据目录由一个服务进程管理，因为元数据索引和写操作锁位于进程内存中。对外部署时通过 HTTPS 反向代理转发请求。

## 管理页面

按默认配置启动后，打开 `http://127.0.0.1:8080/`，用 `.env` 里的管理员令牌登录。管理员目录列出全部题包和包类型，详情显示归档树、标签树及挂载。挂载项标出来源包和节点。下载状态区分可下载、已暂停和等待前置。

登录后可通过「上传或更新 ZIP」发布题包，也可以在题库详情中暂停或恢复下载。删除时先点「查看删除影响」，核对依赖项后再确认「永久删除」。会话有效期为 8 小时，退出或服务重启后须重新登录。

交互式 API 文档位于 `http://127.0.0.1:8080/docs`。

## 发布与依赖

管理员登录后可以发布任意命名空间下的合法题包。清单使用 `formatVersion: 1`，首发的 `releaseVersion` 为 `1`。`libraryId` 使用 `命名空间/包名`，前段同时是作者 ID。`authorName` 仅用于显示昵称。更新沿用包 ID 和包类型，并提高 `releaseVersion`。同一版本的清单和 Markdown 文件内容相同时，可以单独上传或合包重试。

题目包 `problem-library` 用 `problems` 声明题目，可以定义自己的归档和标签，并在 `dependencies` 与 `mounts` 中声明跨包关系。归档基础包 `archive-library` 只提供 `archives`，标签基础包 `tag-library` 只提供 `tags`。归档和标签的根节点均可省略 `parentId`，也可以写 `null`。若开发机上存过早期格式的发行版，使用新的 `OI_LIBRARY_DATA_DIR` 目录开始本轮发布。 [四个示例包](../examples/problem-libraries/README.md)

```text
problem-libraries.zip
├── algorithm-tags/library/
│   └── manifest.json
└── example-library/library/
    ├── manifest.json
    └── …题面和题解
```

一个 ZIP 可带一个或多个题包。每个包以自己的 `manifest.json` 所在目录为根，题包目录不能嵌套。服务用整批上传后的目录校验重复 ID、发行版本、依赖和挂载。整批通过后，各题包单独保存和下载。

```json
{
  "dependencies": [
    { "libraryId": "haloneko/algorithm-tags", "minReleaseVersion": 1 }
  ]
}
```

`minReleaseVersion` 省略时默认为 1。服务允许先发布高层库，安装计划会指出缺失或版本太低的前置库，并标明哪个库需要它。依赖形成循环时拒绝发布，响应中的 `cycle` 给出环路。当前置齐全时，安装计划返回去重后的顺序，所有前置库先于依赖它的库。

新发布的题包默认开启下载。只有自身开启、且所有前置题包都已开启并达到所需版本，题包才出现在公开目录，且可查询详情、计划和下载。暂停基础包会同时从公开目录隐藏依赖它的题包，恢复后按依赖情况自动重新显示。下载开关随元数据保存，发布新版会沿用原有状态。

发布会校验已满足版本要求的挂载目标。`mounts.archives` 指向归档基础包，`mounts.tags` 指向标签基础包。挂载项只写 `{ packageId, nodeId }`，名称和父节点从目标包读取。基础包删除节点后，该节点 ID 会退役。删除整包会移除 ZIP 和发布元数据，另外保留最少的身份登记，用于阻止同名包或退役节点被重新分配。

## HTTP 接口

桌面客户端使用 `/api/libraries` 的公开查询。管理员使用 `/api/admin/libraries` 查看全部题包和依赖状态。管理操作使用登录会话或 `Authorization: Bearer <管理员令牌>`。

路径中的 `{id}` 将完整包 ID 的 `/` 写成 `~`，例如 `/api/libraries/oi-table~contest-archives/plan`。JSON 中使用 `oi-table/contest-archives`。

| 请求 | 结果 |
| --- | --- |
| `GET /api/libraries` | 列出可供用户下载的题包。 |
| `GET /api/libraries/{id}` | 获取可下载题包的元数据、归档、标签与挂载。暂停或前置未齐的题包返回 404。 |
| `POST /api/libraries` | 正文为 ZIP，类型为 `application/zip`。有新包返回 201，更新和重试返回 200。单包响应含 `library` 和 `installPlan`，合包响应含 `libraries` 和整批的 `installPlan`。 |
| `GET /api/libraries/{id}/plan` | 获取可下载题包的依赖顺序。暂停或前置未齐的题包返回 404。 |
| `GET /api/libraries/{id}/download?sha256={digest}` | 返回可下载题包的独立 ZIP。暂停或前置未齐时返回 404，版本摘要冲突时返回 409。 |
| `GET /api/libraries/{id}/deletion` | 获取删除提示、受影响的直接及间接依赖方，以及响应头 `ETag`。 |
| `DELETE /api/libraries/{id}` | 用户确认后，将预览的 `ETag` 原样作为 `If-Match` 发送。删除清单和 ZIP。若库本身或受影响的库已变更，需重新读取删除提示。 |
| `GET /api/admin/libraries` | 列出全部题包，`enabled` 表示下载开关，`available` 表示当前是否满足公开下载条件。 |
| `GET /api/admin/libraries/{id}` | 获取任意已发布题包的元数据、归档、标签、挂载及下载状态。尚未补齐的挂载返回来源 ID，名称和父节点为空。 |
| `GET /api/admin/libraries/{id}/plan` | 查看下载顺序及缺失、过期或暂停的前置题包。 |
| `PATCH /api/admin/libraries/{id}/availability` | 请求体 `{"enabled": false}` 暂停下载，`{"enabled": true}` 恢复下载。返回更新后的题包状态。 |

云端发布检查 ZIP 结构、元数据和依赖。桌面导入器负责逐题校验内容和写入本地题库。上传 ZIP 上限为 40 MiB，解压后的文件与路径总计上限为 128 MiB。单个题包最多包含 32 MiB 的文件与路径以及 32,768 个文件。

## 代码与验证

- `app.py` 组装 FastAPI，并在启动时载入索引。
- `routes.py` 和 `schemas.py` 定义 HTTP 接口、鉴权及响应。
- `service.py` 管理内存元数据和发布、更新、删除流程。
- `package.py` 解析题包，`dependencies.py` 校验依赖图并生成拓扑顺序。
- `store.py` 负责 ZIP 与 JSON 的读写和重启恢复。

```powershell
python -m pip install -r requirements-dev.txt
python -m unittest discover -s tests -v
```
