# 题库与归档包示例

| 包 | 内容 | 前置 |
| --- | --- | --- |
| [比赛归档基础包](./contest-archives) | 用通用归档格式定义 `ICPC → 2026 → 沈阳区域赛` | 无 |
| [算法标签基础包](./algorithm-tags) | 以 `parentId` 组织的知识点树，例如「图论 → 图遍历」 | 无 |
| [示例题库](./example-library) | 区间求和、连通分量两道双语题，归入本包自定义的「练习 → 入门练习」 | 算法标签基础包 |
| [2026 ICPC 亚洲区域赛沈阳站](./icpc-2026-shenyang) | A、B、C、D、F、H、J、L 共 8 题，挂载比赛归档和算法标签 | 比赛归档基础包、算法标签基础包 |

沈阳题库采用 haloneko 整理的中文版。题面包含原题署名、题目描述、输入输出格式、样例和说明。每篇题解的参考代码可用选项卡切换 C++ 和 Python，H、J 两题另附 Python 实现。序号按题号字母的位置分配，缺少资料的题号留空。

## 题包格式

四份清单都使用 `formatVersion: 1` 和 `releaseVersion: 1`，每份包都是完整快照。包 ID 为 `haloneko/包名`，其中 `haloneko` 同时是作者 ID，`authorName` 是显示昵称。

云端服务支持直接上传这些示例打成的 ZIP。桌面端支持从文件夹或 ZIP 导入同一份清单。

## 跨包节点声明

`mounts` 以自定义本地 ID 为键，以 `{ packageId, nodeId }` 为值。沈阳赛 H 题用 `archiveId` 归入「沈阳区域赛」，并在 `tags` 中关联「图遍历」和「构造」。连通分量的 `graph-traversal` 和沈阳赛 H 题的 `graph-walk` 指向算法标签基础包的同一个节点。标签的 `parentId` 指向同包父标签，根标签可省略此字段。
