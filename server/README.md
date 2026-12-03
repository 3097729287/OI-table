# OI-table 云端题库

FastAPI 服务位于 `server/`。接口沿用桌面题包的字段与版本约定。服务启动时从磁盘恢复内存索引，直接保存上传的 ZIP 和一份 `metadata.json`，供列表、详情和安装计划使用。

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

按默认配置启动后，打开 `http://127.0.0.1:8080/`，用 `.env` 里的管理员令牌登录。登录后，左侧可以搜索和选择题库，右侧可以查看版本、直接依赖及下载计划。前置齐全时，可按列表顺序下载。缺少前置时，页面列出所需题库和版本。

登录后可通过「上传或更新 ZIP」发布题包。删除时先点「查看删除影响」，核对依赖项后再确认「永久删除」。会话有效期为 8 小时，退出或服务重启后须重新登录。

交互式 API 文档位于 `http://127.0.0.1:8080/docs`。

## 发布与依赖

每个 ZIP 发布一个题库，清单必须是 `formatVersion: 1`、`complete: true`。服务从清单读取库 ID、名称、整理者、版本和题数。重新上传相同的 ZIP 可以重试。更新沿用库 ID 和整理者 ID，并提高 `releaseVersion`。云端保留当前完整发行版。

已有的独立题包可直接上传。有前置库时，将题库放在 ZIP 的子目录，把 `cloud.json` 放在 ZIP 根目录。桌面导入器仍可从子目录找到原格式的题库。

```text
graph-library.zip
├── cloud.json
└── graph-library/
    ├── manifest.json
    └── …题面和题解
```

```json
{
  "dependencies": [
    { "libraryId": "example-basics", "minReleaseVersion": 2 }
  ]
}
```

`minReleaseVersion` 省略时默认为 1。服务允许先发布高层库，安装计划会指出缺失或版本太低的前置库，并标明哪个库需要它。依赖形成循环时拒绝发布，响应中的 `cycle` 给出环路。当前置齐全时，安装计划返回去重后的顺序，所有前置库先于依赖它的库。

## HTTP 接口

路径以 `/api/libraries` 为起点。管理页使用登录会话，脚本也可以用 `Authorization: Bearer <管理员令牌>` 调用发布和删除接口。列表、详情、依赖计划和下载供桌面客户端直接读取。

| 请求 | 结果 |
| --- | --- |
| `GET /api/libraries` | 列出库和元数据。 |
| `GET /api/libraries/{id}` | 获取单个库的元数据。 |
| `POST /api/libraries` | 正文为 ZIP，类型为 `application/zip`。新发布返回 201，更新和相同包重试返回 200。响应含元数据和安装计划。 |
| `GET /api/libraries/{id}/plan` | 返回 `ready`、`missingPrerequisites` 和 `installationOrder`。 |
| `GET /api/libraries/{id}/download?sha256={digest}` | 返回原 ZIP。客户端按计划顺序下载和安装，传入计划给出的摘要。若期间发行版已更新，接口返回 409，可以重新获取计划。 |
| `GET /api/libraries/{id}/deletion` | 获取删除提示、受影响的直接及间接依赖方，以及响应头 `ETag`。 |
| `DELETE /api/libraries/{id}` | 用户确认后，将预览的 `ETag` 原样作为 `If-Match` 发送。删除清单和 ZIP。若库本身或受影响的库已变更，需重新读取删除提示。 |

云端发布检查 ZIP 结构、元数据和依赖。桌面导入器负责逐题校验内容和写入本地题库。上传 ZIP 上限为 40 MiB，解压后的文件与路径总计上限为 32 MiB。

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
