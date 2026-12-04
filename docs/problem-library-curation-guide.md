# 题库编写说明（第 1 版）

OI-table 的题包由 `manifest.json` 和 UTF-8 Markdown 组成。`formatVersion` 固定填 `1`。每个题包首发的 `releaseVersion` 从 `1` 开始，后续发版只递增发行版本。每次导入或发布都使用完整题包。

题库可以独立定义归档和标签，也可以显式挂载基础包节点。 [四个示例包](../examples/problem-libraries/README.md)

云端服务支持本说明中的清单格式。桌面端支持从文件夹或 ZIP 导入同一份清单。

## 从一题开始

1. 新建一个题库文件夹。把示例里的 `range-sums/` 复制进去，作为第一道题。 [示例题库](../examples/problem-libraries/example-library/library)
2. 在题库文件夹根目录创建 `manifest.json`，填写完整包 ID 和显示名称。新库的 `releaseVersion` 从 `1` 开始。
3. 在桌面版打开「设置 → 数据 → 题库管理 → 导入题包」，拖入题库文件夹或通过选择器选中它，再确认导入。打开新题库，检查题目标题、题面和归档位置。

本例的目录如下。

```text
my-basics/
├── manifest.json
└── range-sums/
    ├── statement.zh-cn.md
    ├── statement.en.md
    ├── solution.zh-cn.md
    └── solution.en.md
```

保存下面的清单，即可按默认文件名读取这四份 Markdown。发布自己的题库前，将 `my-basics` 和 `demo` 换成你分配的稳定 ID。

```json
{
  "formatVersion": 1,
  "kind": "problem-library",
  "libraryId": "demo/my-basics",
  "name": { "zhCN": "基础算法练习", "en": "Basic Algorithms Practice" },
  "authorName": { "zhCN": "示例整理者", "en": "Example Curator" },
  "releaseVersion": 1,
  "archives": [
    { "id": "practice", "name": { "zhCN": "练习场", "en": "Practice" } },
    { "id": "round-one", "parentId": "practice", "name": { "zhCN": "第 1 场", "en": "Round 1" } }
  ],
  "tags": [
    { "id": "sequences", "name": { "zhCN": "序列", "en": "Sequences" } },
    { "id": "prefix-sums", "parentId": "sequences", "name": { "zhCN": "前缀和", "en": "Prefix Sums" } }
  ],
  "problems": [
    {
      "sequence": 1,
      "folder": "range-sums",
      "title": { "zhCN": "区间求和", "en": "Range Sums" },
      "rating": 900,
      "archiveId": "round-one",
      "tags": ["prefix-sums"],
      "solutions": [
        { "id": "prefix-sums", "title": { "zhCN": "前缀和", "en": "Prefix Sums" } }
      ]
    }
  ]
}
```

## 填写清单

| 字段 | 填写规则 |
| --- | --- |
| `formatVersion` | 填 `1`。这是清单格式的版本。 |
| `kind` | 题包使用 `problem-library`，归档基础包使用 `archive-library`，标签基础包使用 `tag-library`。 |
| `libraryId` 和 `name` | 分别填写形如 `demo/my-basics` 的稳定包 ID 和显示名称。更新时沿用同一个 `libraryId`。 |
| `authorName` | 可选的整理者昵称。作者 ID 来自 `libraryId` 的命名空间 `demo`。原题署名可以写在题面中。 |
| `releaseVersion` | 题库的发行版本。每次发布有内容变化的新版本时递增。 |
| `archives`、`tags` | 可选，分别声明本包自己的归档目录和标签。 |
| `dependencies` 和 `mounts` | 可选，用于引用其他包。依赖写完整包 ID，挂载写目标包 ID 及节点 ID。 |
| `problems` | 仅题目包填写。每项登记一道题，填写 `sequence`、`title`，以及用于定位题面的 `folder` 或 `statement`。 |

题目 ID 由 `libraryId` 和 `sequence` 拼成。本例第一道题的 ID 为 `demo/my-basics:1`。已发布的题目更新标题、正文或归档位置时，沿用原序号。下架的序号留给原题。

包 ID 用 `/` 分隔命名空间和包名。每个片段和本地节点 ID 最长 64 个字符，首字符使用小写英文字母或数字，其余字符还可使用短横线和下划线。`sequence` 和 `releaseVersion` 使用 1 到 9,007,199,254,740,991 之间的整数。可选的 `rating` 使用 0 到 4,294,967,295 之间的整数。

## 归档、标签和基础包

### 独立题库

- **归档**由整理者自行定义目录及层级，可用来组织比赛、章节或练习。每题可用 `archiveId` 选择一个目录。
- **标签**描述算法、数据结构等可重叠的知识点。清单顶层 `tags` 定义标签树，`parentId` 为父标签的本地 ID。每题的 `tags` 可引用多个标签 ID，例如 `["tree-dp", "constructive"]`。
- **题解**在每题的 `solutions` 中逐篇登记。每篇填写题内唯一的 `id` 和 `title`，正文可由默认文件名定位。

归档目录也用 `parentId` 指向父目录，`sortOrder` 较小的同级目录靠前。归档和标签的根节点可省略 `parentId`，显式写 `null` 也表示根节点。每棵树的父节点必须定义在本包的同一棵树中，且父子关系不能形成循环。不同包可以用相同的本地 ID，各自拥有独立节点。

给题目贴上「图遍历」即可。浏览上级标签「图论」时，可以汇总后代标签的题目，同一道题只出现一次。

### 公共基础包

基础包在包信息之外只填写自己提供的节点。归档基础包写 `archives`，标签基础包写 `tags`。例如下面的标签基础包提供「图论 → 图遍历」。 [归档基础包示例](../examples/problem-libraries/contest-archives)

```json
{
  "formatVersion": 1,
  "kind": "tag-library",
  "libraryId": "demo/algorithm-tags",
  "name": { "zhCN": "算法标签基础包" },
  "releaseVersion": 1,
  "tags": [
    { "id": "graph-theory", "name": { "zhCN": "图论" } },
    { "id": "graph-traversal", "parentId": "graph-theory", "name": { "zhCN": "图遍历" } }
  ]
}
```

### 挂载公共节点

在 `dependencies` 声明目标基础包的完整 ID。`minReleaseVersion` 默认是 `1`。`mounts.archives` 和 `mounts.tags` 分别指向归档基础包和标签基础包。每个目标由 `{ "packageId": "命名空间/包名", "nodeId": "目标节点" }` 确定。

挂载键是可自定义的本地别名。每一类别内，别名和本地节点共用一组唯一 ID。基础包提供被挂载节点的名称和层级，并维护归档节点的排序。题包只声明使用的节点。下面的沈阳赛示例包含一道题，`h/` 可从现有题库复制。 [沈阳题库](../examples/problem-libraries/icpc-2026-shenyang/library)

```json
{
  "formatVersion": 1,
  "kind": "problem-library",
  "libraryId": "demo/shenyang-practice",
  "name": { "zhCN": "沈阳赛练习" },
  "releaseVersion": 1,
  "dependencies": [
    { "libraryId": "haloneko/contest-archives" },
    { "libraryId": "haloneko/algorithm-tags" }
  ],
  "mounts": {
    "archives": {
      "shenyang-2026": { "packageId": "haloneko/contest-archives", "nodeId": "icpc-2026-shenyang" }
    },
    "tags": {
      "graph-walk": { "packageId": "haloneko/algorithm-tags", "nodeId": "graph-traversal" }
    }
  },
  "problems": [
    {
      "sequence": 8,
      "folder": "h",
      "title": { "zhCN": "H. 完美谜题" },
      "archiveId": "shenyang-2026",
      "tags": ["graph-walk"],
      "solutions": [{ "id": "editorial", "title": { "zhCN": "题解" } }]
    }
  ]
}
```

题目通过本地别名归入「沈阳区域赛」，并关联「图遍历」标签。不同题库可以用不同别名引用同一个基础节点。公共节点以目标包 ID 和节点 ID 共同标识。

## 整理题面和题解

名称、标题等本地化字段使用 `zhCN` 和 `en`，至少提供一种语言。题目标题与题面须提供相同的语言，题解标题与题解正文也须提供相同的语言。题面和题解可分别选择提供哪些语言。

文件保存为 UTF-8 Markdown。题面可按题意、输入格式、输出格式、数据范围和样例组织。中英文版本应使用相同的变量、约束和样例。题解可以依次写思路、关键步骤、边界情况和复杂度。

省略题目的 `statement` 或题解的 `body` 时，应用按 `folder` 和对应标题的语言读取下表中的文件。

| 内容 | 中文文件 | 英文文件 |
| --- | --- | --- |
| 题面 | `<folder>/statement.zh-cn.md` | `<folder>/statement.en.md` |
| 只有一篇题解 | `<folder>/solution.zh-cn.md` | `<folder>/solution.en.md` |
| 有多篇题解 | `<folder>/solutions/<题解 ID>.zh-cn.md` | `<folder>/solutions/<题解 ID>.en.md` |

自定义文件名时，可以显式填写 `statement` 或 `body`，例如 `{ "zhCN": "range-sums/intro.md" }`。显式路径从题包根目录起算，使用 `/`，大小写与实际文件一致。所有正文路径都显式填写时，可以省略 `folder`。给原本只有一篇题解的题目增加第二篇时，也可以用显式 `body` 保留第一篇原有的文件名。

题包根目录内只放 `manifest.json` 和清单引用的 Markdown。附加说明或整理过程中的草稿放在题包目录外。

### 样例输入输出

用 `## 样例 1` 作为分组标题，先写输入，再写输出。两块内容使用 `text` 代码围栏，应用会将输入与期望输出配对。

````markdown
## 样例 1

### 输入

```text
2 1
4 -2
1 2
```

### 输出

```text
2
```
````

### 参考代码选项卡

把同一组实现写成相邻的代码块，并为它们设置相同的 `example`。`title` 是选项卡名称，含空格时用引号包起来。首个实现默认打开。同一语言的多份实现也可以放在一组，分别设置标题即可。

````markdown
## 参考代码

```cpp example=reference title="C++"
long long range_sum(const std::vector<long long>& prefix, int left, int right) {
    return prefix[right] - prefix[left - 1];
}
```

```python example=reference title="Python"
def range_sum(prefix, left, right):
    return prefix[right] - prefix[left - 1]
```
````

## 打包和发布更新

本地可以导入单个目录或 ZIP，也可以把多份题包放进同一个外层目录或 ZIP，每个子目录保留自己的 `manifest.json`。有依赖时，可以先导入基础包，也可以把它们与题包放在同一次导入中。

云端可上传单个题包或包含多个题包的 ZIP。管理员可以发布任意命名空间下的题包。缺少前置包时，安装计划会给出提示，前置齐全后按依赖顺序下载。 [云端发布说明](../server/README.md#发布与依赖)

单包最多 32 MiB、32,768 个文件。桌面单次导入最多 128 MiB、131,072 个目录文件或 ZIP 条目。云端上传的 ZIP 另有 40 MiB 压缩体积上限。

每次发布提交完整题库。新版本中缺席的题目和归档目录会被下架，题目历史版本会保留。

发布更新时沿用 `libraryId` 和原题序号，递增 `releaseVersion`。桌面端可重复导入同版本且解析内容一致的题包。云端同版本重试使用原 ZIP。修改题面、标签或题解后，发一个更高的发行版本。

## 发布前核对

- [ ] 在题库管理里导入目录或 ZIP，确认题库名称、整理者和发行版本。
- [ ] 逐题核对标题和正文的语言，并检查预览里的样例、公式和参考代码选项卡。
- [ ] 检查题目的归档位置，以及每个标签的父节点和挂载目标。
- [ ] 发布更新前，用上一版试导入新版，核对新增、更新和下架数量。发布完整题包时，确认所有应保留的题目都写在清单中。

完整清单见 [示例题库](../examples/problem-libraries/example-library) 和 [沈阳 ICPC 题库](../examples/problem-libraries/icpc-2026-shenyang)。
