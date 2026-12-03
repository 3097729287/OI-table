# 题库数据与本地题包

应用将题库存入 Tauri 应用数据目录下的 `problem-library.sqlite3`。SQLite 结构版本、题包的 `formatVersion` 和每个库的 `releaseVersion` 各自独立。

## 本地题包

在桌面应用的「设置 → 数据 → 题库管理」点击「导入题包」。把一个文件夹或 ZIP 拖进弹窗，也可以用系统选择器选择。核对弹窗显示的名称后点击「导入」。完成后可在右下角展开导入详情，失败时在弹窗查看原因并重试。

根目录含有 `manifest.json` 时导入一个题库，否则查找子目录中的清单并导入所有题库。所有题库校验通过后在同一个 SQLite 事务写入，格式错误或版本冲突会回滚整批改动。示例目录采用正在梳理的新版格式，当前分支的客户端还未接入。

题库名称旁显示发行版本，整理者列优先显示清单里的名称，其次显示整理者 ID。可以在对应题库行启用、停用或卸载。重新安装已卸载的库时，再选择该库的题包。

每个库目录有一份 `manifest.json`，题面和题解使用相对路径引用 UTF-8 Markdown。每个库最多 32 MiB 和 32768 个文件，单次导入最多 128 MiB，目录下最多 131072 个文件，ZIP 内最多 131072 个条目。库目录之间可有包装层，库目录内部仅包含清单和清单引用的文件。 [四个示例包](../examples/problem-libraries/README.md)

### 新版包身份与挂载约定

- 每个包使用 `formatVersion: 1` 和形如 `haloneko/example-library` 的 `libraryId`。`releaseVersion` 从 `1` 起递增。每份包都是完整快照，新版本中缺席的题目和节点下架。
- 作者 ID 取自 `libraryId` 的命名空间。例如 `haloneko/example-library` 的作者 ID 为 `haloneko`，第一题 ID 为 `haloneko/example-library:1`。`authorName` 是可选的显示昵称。更改昵称不产生新的题目内容版本。ID 片段用小写英文字母、数字、短横线和下划线，序号与发行版本为 JavaScript 安全整数范围内的正整数。
- 本地化字段使用 `{ "zhCN": "…", "en": "…" }`。只提供一种语言时，题面和题目标题必须有同一种语言，题解内容和题解标题也遵循这一约定。题解可独立指定 ID，并随题目版本保存。双语名称适用于题库、署名、归档和标签。
- 归档目录及层级由整理者定义，题目可以通过 `archiveId` 选择一个目录。标签通过 `parentId` 组成树，根标签可省略 `parentId`，题目可以关联多个标签。

题目包使用 `problem-library`，通过 `problems` 声明题目，也可以自定义本地节点。归档基础包 `archive-library` 和标签基础包 `tag-library` 在包信息之外只填写各自的 `archives` 或 `tags`。不同包的同名 ID 各自独立。

需要共用节点时，`dependencies` 声明完整包 ID 与最低版本。`mounts.archives`、`mounts.tags` 把本地别名映射到对应基础包的 `{ "packageId": "命名空间/基础包", "nodeId": "节点 ID" }`。被引用节点的名称和父子关系由基础包维护。详见 [题库编写说明](./problem-library-curation-guide.md#归档标签和基础包)。

### 题目目录与默认文件名

每个 `problems` 项可以用 `folder` 指定题目目录。路径以题包根目录为起点，用 `/` 分隔。省略 `statement` 或某篇题解的 `body` 时，导入器根据对应标题中提供的语言读取以下文件。

| 内容 | 中文 `zhCN` | 英文 `en` |
| --- | --- | --- |
| 题面 | `<folder>/statement.zh-cn.md` | `<folder>/statement.en.md` |
| 只有一篇题解 | `<folder>/solution.zh-cn.md` | `<folder>/solution.en.md` |
| 有多篇题解 | `<folder>/solutions/<id>.zh-cn.md` | `<folder>/solutions/<id>.en.md` |

每篇题解仍通过 `solutions` 声明自己的 `id` 和 `title`。题面标题和题解标题分别决定需要读取哪些语言。缺少对应的文件时，导入会提示缺失路径。

自定义文件名时可以显式填写 `statement` 或 `body`，路径依旧从题包根目录解析。所有题面和题解都显式指定路径时可以省略 `folder`。给原本只有一篇题解的题目新增题解时，可以用显式 `body` 继续引用原文件。

以下清单使用默认路径，并从 `range-sums/` 读取中英文题面与题解。

```json
{
  "formatVersion": 1,
  "kind": "problem-library",
  "libraryId": "demo/example-default-paths",
  "name": { "zhCN": "默认路径示例库", "en": "Default Paths Example Library" },
  "releaseVersion": 1,
  "problems": [
    {
      "sequence": 1,
      "folder": "range-sums",
      "title": { "zhCN": "区间求和", "en": "Range Sums" },
      "solutions": [
        { "id": "prefix-sums", "title": { "zhCN": "前缀和", "en": "Prefix Sums" } }
      ]
    }
  ]
}
```

## 浏览题库与归档

「题库 → 全部题目」列出已启用题库的题目。点击箭头展开标签题单，点击标签名称打开对应列表。多标签题目会出现在各自对应的题单中。

「归档 → 题库归档」按题库显示目录。点击目录名称打开题单，包含该目录及其后代目录中的题目。点击箭头展开直属子目录和题目。题单支持按标题或题目 ID 搜索和分页，点击题目打开独立标签页。

题面在标签页内居中显示，支持 Markdown 标题、列表、表格和代码块，以及 `$…$` 行内公式与独立的 `$$` 公式块。链接显示其文字，图片显示替代文字。

围栏后的第一个词指定语法解析语言，`title` 指定标签显示名，`example` 指定示例组名。相邻代码块写同一个 `example` 就会归入同一组，每个代码块占一个标签，同一种语言可以有多个写法。省略 `title` 时显示语言名，每组默认打开第一项。带空格的值用引号包起来。当前支持 C++（`cpp` 或 `c++`）和 Python（`python` 或 `py`）。

````markdown
```cpp example=分组1
long long range_sum(const std::vector<long long>& prefix, int left, int right) {
    return prefix[right] - prefix[left - 1];
}
```

```python title="Python 写法一" example=分组1
def range_sum(prefix, left, right):
    return prefix[right] - prefix[left - 1]
```

```py example=分组1 title="Python 写法二"
def range_sum(prefix, left, right):
    start = left - 1
    return prefix[right] - prefix[start]
```
````

题目页可切换题面、题解和代码草稿。内容语言默认跟随界面，也可独立选择简体中文或 English。所选语言缺少翻译时，页面显示可用译文并标明语言。题目包含多篇题解时，可在题解区选择。

题目默认使用双栏，可在「设置 → 编辑器 → 题目默认布局」调整新标签页的布局。题目页的「双栏」按钮可临时切换布局。初始双栏左侧依次显示题面、题解和提交记录，右侧上方是代码，下方是测试输入和运行结果。提交记录按时间倒序展示当前题目的判定、语言和题目版本。拖动标签名可排序或移动到其他窗格，拖到窗格边缘可新增分屏。拖动分隔条或聚焦后用方向键可调整尺寸。窗格空间不足时所有标签合并到同一栏，空间恢复后沿用此前布局。切换语言、布局或移动标签时会保留代码草稿和测试输入。

「设置 → 编辑器 → 默认编程语言」决定题目打开时载入哪种语言的草稿。在题目编辑器中选择语言也会更新这项全局设置。每道题分别保存 C++ 和 Python 草稿，并记录该题最后编辑或手动选择的编程语言。所有题目的编辑操作分批追加到同一个本地恢复日志，右下角在日志落盘后显示已保存，失败时可以重试。应用在主窗口显示后、正常关闭时，以及运行期间每 20 分钟将日志合并到各题的正式文件。应用异常退出后，也可以从日志恢复已保存的编辑。编辑期间两种语言各自保留撤销记录。输入时显示补全和语法提示，也可以按 `Ctrl+Space` 查找补全。发现语法问题时，底部的问题计数可打开诊断详情。本机编译错误会随运行结果显示，包含宏展开后的错误。

在「测试输入」的纯文本编辑器填写标准输入，然后在代码窗格点击「本地运行」。测试输入沿用代码编辑器的行号、滚动条和撤销操作。应用按当前语言运行草稿并打开「运行结果」，显示标准输出、标准错误、耗时和退出码。C++ 使用系统 `PATH` 中的 `g++` 或 `clang++` 编译，Python 使用 Python 3。程序以当前系统用户身份在临时目录内运行。编译上限 15 秒，运行上限 5 秒，源码、输入和每路捕获输出各限 256 KiB。

## 收藏题目

点击题目工具栏的星标，在浮层中勾选或取消收藏组。题目收藏后显示黄色实心星标。「全部收藏」汇总「默认收藏夹」和各自建分组，同一道题只列一次。在侧栏右键点击「全部收藏」可以新建分组，右键点击自建分组可以重命名或删除。已有的预置分组收藏会合并至「默认收藏夹」。

收藏列表沿用题库归档的搜索和分页。收藏按题目 ID 保存在本地数据库。题库停用、卸载或题目下架后，收藏列表仍显示题目和当前状态。

## 更新与历史

导入先校验整包，再开启 SQLite 写事务。题库按发行版本比较先后。同版本的相同包可重试，内容有冲突时返回错误，旧版本不能覆盖新版本。清单哈希包含库名、整理者、归档、标签定义以及各题的哈希。题目哈希包含双语内容、题解、署名、等级分、归档 ID 和标签关联。摘要根据校验后的内容计算。默认路径和显式路径解析到相同内容时，哈希一致。JSON 数组的排列顺序也不影响结果。个人收藏和提交记录独立保存。

题目内容发生变化时，以当次发行版本保存新的内容版本。完整快照下架的题目保留 ID 和已保存版本。停用和卸载都会将库从题目列表、标签题单和归档树中隐藏。卸载后仍保留历史内容与关系数据，重装同一版本或更新版本时恢复该库身份。指定题目 ID 和内容版本仍可读取历史详情，归档和标签名称使用库当前保存的名称。

## Tauri 接口

前端共享接口位于 [problemLibrary.ts](../src/shared/problemLibrary.ts)。管理页通过原生命令选择并导入文件夹或 ZIP。

| 命令 | 输入与结果 |
| --- | --- |
| `pick_problem_library_source` | 接收 `source`（`directory` 或 `zip`）和选择器标题 `title`，返回所选路径，取消时返回 `null`。 |
| `import_problem_libraries_from_path` | 接收文件夹或 ZIP 的绝对路径 `path`，返回逐库导入结果。 |
| `list_problem_libraries` | 返回已知题库及其发行版本和状态，包含已卸载的库。 |
| `set_problem_library_enabled` | 用 `libraryId` 和 `enabled` 切换启停。已卸载的库可通过导入题包重新安装。 |
| `uninstall_problem_library` | 按 `libraryId` 卸载。 |
| `list_library_problems` | 接收 `query`，支持库、归档、标签和中英文标题搜索。用 `tagId` 查带指定标签的题，用 `untagged: true` 查没有标签的题。按归档筛选时，`includeDescendants: true` 包含子目录，省略时只查直属题目。每页最多 50 条，下一页将 `nextCursor` 传给 `after`。 |
| `get_library_problem` | 按 `id` 读取详情，传入 `contentVersion` 可读取历史版本。 |
| `list_library_archive_children` | 按 `libraryId` 和可选 `parentId` 列出直属目录，返回每个目录的直属题数 `problemCount` 和包含后代目录的题数 `subtreeProblemCount`。 |
| `list_library_tag_groups` | 查询启用题库中当前在架题目的标签、双语名称和题数，可用 `libraryId` 缩小范围。以 `包ID:节点ID` 分组，只有挂载到同一目标节点的标签会合并。无标签的分组返回 `id: null` 和 `name: null`。 |

后端失败返回 `{ code, message }`。题包格式或引用异常使用 `invalid_package`，低于已安装发行版本时返回 `stale_release`，同版本内容冲突时返回 `release_conflict`。数据库结构版本不受支持时返回 `unsupported_database`，原数据库文件保留在原处。

## 验证

```powershell
cargo test --manifest-path src-tauri/Cargo.toml problem_library
```

测试使用临时 SQLite 库，覆盖独立发行版本、同版本重试与冲突、全量更新、事务回滚、停用和卸载重装。SQLite 外键保留收藏和提交对原题的引用，提交还可关联当时的内容版本。
