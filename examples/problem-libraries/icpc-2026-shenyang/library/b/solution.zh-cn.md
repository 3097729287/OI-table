# B. 奇异覆盖

给定一棵 $n$ 个顶点的树，用尽量少的连通诱导子图覆盖所有边，要求每张子图的独立集个数为奇数，空集也计入。

**答案只有 1 或 2。** 想用一张子图覆盖所有边，就必须选入每条边的两个端点，也就是整棵树。若整树的独立集个数为偶数，下面构造两张子图。两张图都保留所有非叶子，区别只在于选哪些叶子。

## 用两个比特计算独立集

对于根为 $u$ 的子树，记 $(a,b)$ 为两类独立集个数的奇偶性，其中 $a$ 对应不选 $u$，$b$ 对应选 $u$。若某个孩子的状态为 $(a,b)$，则它对父亲两个状态的贡献为

$$
C(a,b)=(a\oplus b,\ a).
$$

父亲不选时，孩子选或不选都行。父亲选中时，孩子只能不选。各个孩子可以独立决定，所以把所有贡献按位相乘就得到父亲的状态。空乘积为 $(1,1)$，这也是一片普通叶子的状态。若某个方案删去了该叶子，则只有空集，状态为 $(1,0)$。

## 如何同时构造两张图

取原树的一片叶子 $r$ 暂时拿开，以它的邻点 $s$ 为根。自底向上，在每棵子树里准备红、蓝两份方案，要求它们的状态**非零且互不相同**。红蓝只是局部名称，合并时可以交换。

1. **叶子。** 红图省略它，蓝图保留它。两份状态分别为 $(1,0)$ 和 $(1,1)$。
2. **内部节点。** 两张图都加入当前节点。对每个孩子的两份状态施加 $C$，再安排红蓝顺序，使红色贡献的第一位为 1、蓝色贡献的第二位为 1。

第二步总能做到。$C$ 把三个非零状态依次映为 $01\to10\to11\to01$，所以孩子的两个贡献依然不同。它们只有以下三种配对方式。

| 孩子的两个贡献 | 分给红图 | 分给蓝图 |
| --- | --- | --- |
| $01,10$ | $10$ | $01$ |
| $01,11$ | $11$ | $01$ |
| $10,11$ | $10$ | $11$ |

合并后，红状态第一位为 1，蓝状态第二位为 1，两者都非零。若它们相等，就必须同时为 $11$。这要求每个孩子的两项贡献都为 $11$，与孩子给出的贡献互不相同矛盾。于是归纳条件一直成立到 $s$。

## 把最后一片叶子放回去

设 $s$ 在某张图中的状态是 $(a,b)$。省略 $r$ 时，总数的奇偶性是 $a\oplus b$。加入 $r$ 时，按是否选 $r$ 分类，总数的奇偶性是 $(a\oplus b)\oplus a=b$。因此作如下选择。

| $s$ 的状态 | 对 $r$ 的操作 | 最终独立集个数 |
| --- | --- | --- |
| $01$ | 加入 | 奇数 |
| $10$ | 省略 | 奇数 |
| $11$ | 加入 | 奇数 |

两张图在 $s$ 处的状态不同，至多一张图省略 $r$，所以边 $rs$ 得到覆盖。其余每片叶子都恰好出现一次，所有原树内部顶点都出现在两图中，因此每条边都得到覆盖。删去原树的部分叶子仍保留连通性。这样，当整树独立集个数为偶数时，两张图既可行又达到下界。对于 $n=2$，整树本身有三个独立集，直接输出即可。

## 实现、复杂度与样例

在同一次逆序遍历中，再维护一份保留全部顶点的状态。若这份状态在 $s$ 的第二位为 1，接回 $r$ 后整树就有奇数个独立集，直接输出整树。否则，每个孩子都已记录它在父亲处是否交换红蓝。按从根到叶的顺序，把路径上的交换标记异或，就能恢复各叶子最终属于哪张图。

时间和空间复杂度都是 $O(n)$。输出的顶点总数至多 $2n\le 10^6$，满足题目的 $2\times10^6$ 限制。两份代码都用迭代遍历，可以处理 $5\times10^5$ 个点的链。

样例中，程序构造出 $\{3,4,5,6\}$ 和 $\{1,2,3,4,5,7\}$。前一张图是以 4 为中心的三叶星，独立集有 $2^3+1=9$ 个，后一张有 23 个。整树有 38 个独立集，因此最少需要两张图。

## 参考

Minuswy 的同场记录提到了最优张数为 1 或 2，以及在两张图中分别选择叶子的思路。上文给出了具体的状态合并规则和构造证明。[《2026icpc沈阳游记》](https://www.luogu.com.cn/article/dwnc7c81)

## 参考代码

```cpp example=reference title="C++"
#include <iostream>
#include <utility>
#include <vector>

int main() {
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);

    int n;
    std::cin >> n;
    std::vector<std::vector<int>> graph(n + 1);
    for (int i = 1; i < n; ++i) {
        int u, v;
        std::cin >> u >> v;
        graph[u].push_back(v);
        graph[v].push_back(u);
    }

    int leaf = 1;
    while (graph[leaf].size() != 1) ++leaf;
    int root = graph[leaf][0];
    std::vector<int> parent(n + 1), order{root};
    parent[root] = leaf;
    for (std::size_t i = 0; i < order.size(); ++i) {
        int u = order[i];
        for (int v : graph[u]) {
            if (v != parent[u]) {
                parent[v] = u;
                order.push_back(v);
            }
        }
    }

    // The high bit counts sets excluding the root, the low bit including it.
    constexpr int contribution[] = {0, 2, 3, 1};
    std::vector<unsigned char> full(n + 1, 3), red(n + 1, 3), blue(n + 1, 3);
    std::vector<unsigned char> swapped(n + 1);
    for (auto it = order.rbegin(); it != order.rend(); ++it) {
        int u = *it;
        if (graph[u].size() == 1) red[u] = 2;  // Omit this leaf in red.
        if (u == root) break;
        int p = parent[u];
        full[p] &= contribution[full[u]];
        int left = contribution[red[u]], right = contribution[blue[u]];
        if (!(left & 2) || !(right & 1)) {
            std::swap(left, right);
            swapped[u] = 1;
        }
        red[p] &= left;
        blue[p] &= right;
    }

    // Restoring the reserved leaf makes the total parity equal to the low bit.
    if (full[root] & 1) {
        std::cout << 1 << '\n' << n;
        for (int u = 1; u <= n; ++u) std::cout << ' ' << u;
        std::cout << '\n';
        return 0;
    }

    std::vector<int> groups[2];
    for (int u : order) {
        swapped[u] ^= swapped[parent[u]];
        if (graph[u].size() == 1) {
            groups[1 ^ swapped[u]].push_back(u);
        } else {
            groups[0].push_back(u);
            groups[1].push_back(u);
        }
    }
    if (red[root] & 1) groups[0].push_back(leaf);
    if (blue[root] & 1) groups[1].push_back(leaf);
    std::cout << 2 << '\n';
    for (const auto& group : groups) {
        std::cout << group.size();
        for (int u : group) std::cout << ' ' << u;
        std::cout << '\n';
    }
}
```

```python example=reference title="Python"
import sys


# State bits: (root excluded, root included). A child contributes
# (excluded XOR included, excluded) to its parent's two products.
CONTRIBUTION = (0, 2, 3, 1)


def cover(graph):
    n = len(graph) - 1
    leaf = next(u for u in range(1, n + 1) if len(graph[u]) == 1)
    root = graph[leaf][0]
    parent = [0] * (n + 1)
    parent[root] = leaf
    order = [root]
    for u in order:
        for v in graph[u]:
            if v != parent[u]:
                parent[v] = u
                order.append(v)

    # Empty products are (1, 1). The three arrays represent the full
    # subtree and its two candidate subgraphs, respectively.
    full = bytearray([3]) * (n + 1)
    red = full.copy()
    blue = full.copy()
    swapped = bytearray(n + 1)
    for u in reversed(order):
        if len(graph[u]) == 1:
            red[u] = 2  # The red candidate omits this leaf.
        if u == root:
            break
        p = parent[u]
        full[p] &= CONTRIBUTION[full[u]]
        left = CONTRIBUTION[red[u]]
        right = CONTRIBUTION[blue[u]]
        if not (left & 2 and right & 1):
            left, right = right, left
            swapped[u] = 1
        red[p] &= left
        blue[p] &= right

    # Attaching the reserved leaf makes the total parity equal to the
    # previous root-included bit.
    if full[root] & 1:
        return [range(1, n + 1)]

    groups = ([], [])
    for u in order:
        swapped[u] ^= swapped[parent[u]]
        if len(graph[u]) == 1:
            groups[1 ^ swapped[u]].append(u)
        else:
            groups[0].append(u)
            groups[1].append(u)
    if red[root] & 1:
        groups[0].append(leaf)
    if blue[root] & 1:
        groups[1].append(leaf)
    return groups


def main():
    read = sys.stdin.buffer.readline
    n = int(read())
    graph = [[] for _ in range(n + 1)]
    for _ in range(n - 1):
        u, v = map(int, read().split())
        graph[u].append(v)
        graph[v].append(u)

    groups = cover(graph)
    print(len(groups))
    for group in groups:
        print(len(group), " ".join(map(str, group)))


if __name__ == "__main__":
    main()
```
