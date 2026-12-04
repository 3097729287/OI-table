# F. MEX 删除

每次可以选任意非空的一组元素。将组内所有非负差值除以 $d$ 并向下取整，所得集合的 MEX 就是这次删除的代价。元素删除后，其余元素的数值及相对顺序不变，所以可以先把各次要删的元素分好组。

## 什么时候能用总代价 1 或 2 删完？

每个元素都可以与自己配对，商的集合一定含 $0$，因此每次操作至少花费 $1$。一组元素的删除代价恰为 $1$，等价于组内没有商为 $1$ 的一对元素，即没有差值落在 $[d,2d)$ 中。

把每个下标看成一个点。若 $i<j$ 且 $d\le a_j-a_i<2d$，就在两点间连边。这样，代价为 $1$ 的组恰好是图的非空独立集。无边时可以一次删完。有边且能二染色时，分两个颜色各删一次即可。

还有一种总代价为 $2$ 的可能，即一次操作的 MEX 就是 $2$。此时全体元素中没有差在 $[2d,3d)$ 的一对。这种情况下也一定能二染色，证明如下。

取尚未染色的最小值 $x$，把 $[x,x+d)$ 内的元素染红，把 $[x+d,x+2d)$ 内的元素染蓝。$[x+2d,x+3d)$ 中没有元素，否则它与 $x$ 的差就会产生商 $2$。因此下一轮起点至少是 $x+3d$。同轮同色的两个数相差小于 $d$，不同轮同色的两个数相差大于 $2d$，所以同色点之间没有边。重复即可染完。

## 为什么答案最多是 3？

给 $a_i$ 涂上颜色 $\lfloor a_i/d\rfloor\bmod 3$。同色两数若位于同一个长度为 $d$ 的块，差小于 $d$。若位于不同块，块编号至少相差 $3$，两数之差大于 $2d$。因此三个颜色都是独立集，逐个删除非空颜色，总花费至多为 $3$。

因此，无边输出 $1$，有边且可二染色输出 $2$，有奇环输出 $3$。在最后一种情形，两次代价 $1$ 与一次代价 $2$ 都已由前面的证明排除。

## 只保留线性条边

完整图可能有 $\Theta(n^2)$ 条边。利用输入已排序，对每个 $i$ 用双指针找到它右侧邻居的下标区间 $[L_i,R_i)$。$L_i$ 是第一个满足 $a_j\ge a_i+d$ 的下标，$R_i$ 是第一个满足 $a_j\ge a_i+2d$ 的下标。找不到时取 $n$。两个端点都随 $i$ 单调不减，下标从 $0$ 开始。

令 $R_{-1}=0$。处理 $i$ 时，只从 $i$ 连向满足下式的各点。

$$
  \max(L_i,R_{i-1}-1)\ \le j<R_i.
$$

若当前邻居与上一个区间没有交集，公式会保留全部邻居。若有交集，交集是 $[L_i,R_{i-1})$。其中所有点都是 $i-1$ 的邻居，在满足之前约束的二染色中必为同色。于是只需保留 $i$ 到代表点 $R_{i-1}-1$ 的一条边，就能让 $i$ 与整个交集异色。对于右端新出现的邻居，则逐一连边。由此逐个下标归纳，稀疏图与完整图允许的二染色完全相同。

每个下标最多作为新邻居出现一次，每轮额外至多保留一个代表点。边数至多 $2n$，第一次出现非空邻居区间时也一定会留下边。最后用栈遍历稀疏图的各个连通分量并二染色。每组时间和额外空间都是 $O(n)$。

## 样例走读

| 数组 | $d$ | 为什么最优 |
| --- | ---: | --- |
| $1,2,3,5$ | 2 | $1,3$ 的差为 $2$，总代价至少为 $2$。分成 $\{1,5\}$ 和 $\{2,3\}$ 两组，每组代价都是 $1$。 |
| $1,3,4,6,6,8$ | 3 | $1\to4\to8\to3\to6\to1$ 是一个五环，每条边之差都在 $[3,6)$。图不能二染色，答案是 $3$。 |
| $2,5,5,6,7,8,9,9$ | 9 | 最大差只有 $7$，整组删除的 MEX 是 $1$。 |

同场选手在赛时记录中提到了答案上界为 $3$，以及用二分图判定答案是否为 $2$。上文给出了这两个结论的证明和保留邻居代表的线性建图方法。[Minuswy《2026icpc沈阳游记》](https://www.luogu.com.cn/article/dwnc7c81)

## 参考代码

```cpp example=reference title="C++"
#include <algorithm>
#include <iostream>
#include <vector>

int minimum_cost(const std::vector<int>& values, int d) {
    if (values.back() - values.front() < d) return 1;

    int n = static_cast<int>(values.size());
    std::vector<std::vector<int>> graph(n);
    int left = 0, end = 0;
    bool has_edge = false;
    for (int i = 0; i < n; ++i) {
        int previous_end = end;
        long long low = values[i] + 1LL * d;
        long long high = values[i] + 2LL * d;
        while (left < n && values[left] < low) ++left;
        end = std::max(end, left);
        while (end < n && values[end] < high) ++end;

        // Keep every new neighbor and one representative of the overlap.
        for (int j = std::max(left, previous_end - 1); j < end; ++j) {
            graph[i].push_back(j);
            graph[j].push_back(i);
            has_edge = true;
        }
    }

    if (!has_edge) return 1;
    std::vector<int> color(n);
    std::vector<int> stack;
    for (int start = 0; start < n; ++start) {
        if (color[start]) continue;
        color[start] = 1;
        stack.push_back(start);
        while (!stack.empty()) {
            int i = stack.back();
            stack.pop_back();
            int other = 3 - color[i];
            for (int j : graph[i]) {
                if (!color[j]) {
                    color[j] = other;
                    stack.push_back(j);
                } else if (color[j] != other) {
                    return 3;
                }
            }
        }
    }
    return 2;
}

int main() {
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);
    int tests;
    std::cin >> tests;
    while (tests--) {
        int n, d;
        std::cin >> n >> d;
        std::vector<int> values(n);
        for (int& value : values) std::cin >> value;
        std::cout << minimum_cost(values, d) << '\n';
    }
}
```

```python example=reference title="Python"
import sys


def minimum_cost(values, d):
    if values[-1] - values[0] < d:
        return 1

    n = len(values)
    graph = [[] for _ in range(n)]
    left = end = 0
    has_edge = False
    for i, x in enumerate(values):
        previous_end = end
        while left < n and values[left] < x + d:
            left += 1
        end = max(end, left)
        while end < n and values[end] < x + 2 * d:
            end += 1

        # Keep every new neighbor and one representative of the overlap.
        for j in range(max(left, previous_end - 1), end):
            graph[i].append(j)
            graph[j].append(i)
            has_edge = True

    if not has_edge:
        return 1
    color = bytearray(n)
    for start in range(n):
        if color[start]:
            continue
        color[start] = 1
        stack = [start]
        while stack:
            i = stack.pop()
            other = 3 - color[i]
            for j in graph[i]:
                if not color[j]:
                    color[j] = other
                    stack.append(j)
                elif color[j] != other:
                    return 3
    return 2


def main():
    data = iter(map(int, sys.stdin.buffer.read().split()))
    answers = []
    for _ in range(next(data)):
        n, d = next(data), next(data)
        values = [next(data) for _ in range(n)]
        answers.append(str(minimum_cost(values, d)))
    print('\n'.join(answers))


if __name__ == '__main__':
    main()
```
