# C. 缓存与否

缓存能放两个地址。直接访问耗时 $A$，缓存顺序保持原样。通过缓存访问时，命中耗时 $B$，未命中耗时 $C$，访问的地址都会成为最近使用的地址。求处理全部请求的最小总耗时。

## 从总耗时转成节省量

全部直接访问的耗时为 $nA$。以它为基准，每次直接访问的收益为 $0$，缓存命中的收益为 $h=A-B$，未命中的收益为 $s=A-C$。题目保证 $B\le C$，所以 $h\ge s$。如果 $A\le B$，全部直接访问就已最优。下面考虑 $h>0$。

## 每次只更新包含当前地址的缓存对

处理完一段前缀后，维护两种最大收益。

- $P[x,y]$ 表示缓存内的地址恰好为 $\{x,y\}$ 时的最大收益，两者的先后顺序均可。用 $0$ 表示空槽，因此 $P[x,0]$ 代表缓存里只有 $x$。
- $F[y]$ 表示最近使用的缓存地址为 $y$ 时的最大收益，另一个槽可以放任意地址或留空。$F[0]=0$ 代表缓存一直为空。

初始时只有空缓存可达，其余状态均为 $-\infty$。现在请求地址 $x$，固定一个 $y\ne x$，考虑怎样在处理后留下 $\{x,y\}$。

1. **原来已有这对地址。** 通过缓存访问 $x$ 会命中，收益为 $P[x,y]+h$。直接访问也能保留这对地址，但少赚了 $h$。
2. **原来最近使用的是 $y$。** 如果缓存中没有 $x$，插入 $x$ 时会保留 $y$，收益为 $F[y]+s$。当 $y=0$ 时，这一步就是首次插入。如果取得 $F[y]$ 的状态恰好也含有 $x$，它已经属于第一种情况，此时 $P[x,y]+h\ge F[y]+s$。因此可以直接使用 $F[y]$，省去枚举原来的另一个地址。

综上，转移只用到旧值：

$$
P'[x,y]=P'[y,x]=\max\bigl(P[x,y]+h,\;F[y]+s\bigr).
$$

右侧的最优值总能通过缓存访问 $x$ 取得，此时 $x$ 最近使用。所以 $F'[x]=\max_{y\ne x}P'[x,y]$。其他 $F[y]$ 全部保留，涵盖了直接访问 $x$、保留旧缓存顺序的策略。对于不含 $x$ 的缓存对，也只有直接访问能保留它们，其收益不变。

这就枚举了直接访问、缓存命中、缓存未命中的全部可能。结合空缓存初值，逐个请求更新即可得到每个前缀的最优收益。最终答案为 $nA-\max_{0\le y\le m}F[y]$。

## 样例中的一次取舍

第四组请求为 $1,2,2,3,1$，费用为 $A=3,B=1,C=4$。前三次使用缓存后，缓存从最近到最久为 $[2,1]$。若第四次也走缓存，会花 $4$ 并淘汰 $1$。改为花 $3$ 直接访问 $3$，最后的 $1$ 仍能命中。这样总耗时为 $4+4+1+3+1=13$。

## 实现与复杂度

每次请求只需扫描 $m$ 个可能的 $y$，对称写回第 $x$ 行和第 $x$ 列。由于 $m\le n$，初始化的 $O(m^2)$ 也包含在总时间 $O(nm)$ 内。DP 占用 $O(m^2)$ 空间，C++ 可以逐个读入请求，累计收益和总时间都使用 64 位整数。

Python 版用大整数同时处理一整行，以减少解释器循环。令 $d=C-B$，则 $s=h-d$，同一个转移可以写成

$$
P'[x,y]=\max(P[x,y],\,F[y]-d)+h.
$$

每个地址占一个 64 位字段。比较两行时，先把左边每个字段的最高位置 $1$ 再减右边，这样各字段之间不会借位。结果的最高位为 $1$ 表示该字段左值较大或相等，据此选出逐字段最大值，最后每个字段统一加 $h$。实现给可达收益加上 $2^{55}$，用 $0$ 初始化不可达项。所有请求的收益变化绝对值之和至多 $10^{14}$，因此不可达项即使累加也不会超过可达项，每个字段的最高位也始终可供比较使用。

## 参考

lizihan250 的同场复盘提到用全局偏移处理直接访问，并维护每行的最优值。这里用 $nA$ 抵消直接访问的费用，再用 $F[y]$ 汇总最近使用地址相同的状态。[《2026 ICPC 沈阳站 游记：记忆回响》](https://www.luogu.com.cn/article/hiz7yp4u)

## 参考代码

```cpp example=reference title="C++"
#include <algorithm>
#include <iostream>
#include <vector>

using i64 = long long;

int main() {
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);

    int tests;
    std::cin >> tests;
    while (tests--) {
        int n, m;
        i64 direct, hit, miss;
        std::cin >> n >> m >> direct >> hit >> miss;
        const i64 hit_gain = direct - hit;
        const i64 miss_gain = direct - miss;
        constexpr i64 unreachable = -(1LL << 60);
        std::vector<std::vector<i64>> pair(m + 1, std::vector<i64>(m + 1, unreachable));
        std::vector<i64> best(m + 1, unreachable);
        best[0] = 0;  // Address 0 represents an empty slot.

        for (int i = 0; i < n; ++i) {
            int x;
            std::cin >> x;
            if (hit_gain <= 0) continue;
            for (int y = 0; y <= m; ++y) {
                if (y == x) continue;
                i64 gain = std::max(pair[x][y] + hit_gain, best[y] + miss_gain);
                pair[x][y] = pair[y][x] = gain;
                best[x] = std::max(best[x], gain);
            }
        }
        std::cout << n * direct - *std::max_element(best.begin(), best.end()) << '\n';
    }
}
```

```python example=reference title="Python"
import sys


def lane_max(left, right, guards):
    # Each 64-bit lane has a spare high bit, so subtraction cannot borrow
    # from its neighbour. The mask selects the larger value in each lane.
    flags = ((left | guards) - right) & guards
    mask = flags - (flags >> 63)
    return right ^ ((left ^ right) & mask)


def minimum_time(requests, m, direct, hit, miss):
    baseline = len(requests) * direct
    if direct <= hit:
        return baseline

    miss_penalty = miss - hit
    width = m + 1
    ones = ((1 << (64 * width)) - 1) // ((1 << 64) - 1)
    guards = ones << 63
    hit_gains = (direct - hit) * ones
    # Reachable scores are shifted above all scores from an unreachable state.
    bias = 1 << 55
    pair = memoryview(bytearray(8 * width * width)).cast('Q')
    rows = [pair[i * width:(i + 1) * width] for i in range(width)]
    columns = [pair[i::width] for i in range(width)]
    # threshold[y] stores best[y] - miss_penalty, with the same bias.
    threshold = memoryview(bytearray(8 * width)).cast('Q')
    threshold[0] = bias - miss_penalty

    for x in requests:
        row = rows[x]
        old = int.from_bytes(row, sys.byteorder)
        limits = int.from_bytes(threshold, sys.byteorder)
        updated = lane_max(old, limits, guards) + hit_gains
        row[:] = memoryview(updated.to_bytes(8 * width, sys.byteorder)).cast('Q')
        row[x] = 0  # Two slots cannot hold the same address.
        columns[x][:] = row
        threshold[x] = max(row) - miss_penalty

    best_saving = max(threshold) + miss_penalty - bias
    return baseline - best_saving


def main():
    data = iter(map(int, sys.stdin.buffer.read().split()))
    answers = []
    for _ in range(next(data)):
        n, m, direct, hit, miss = (next(data) for _ in range(5))
        requests = [next(data) for _ in range(n)]
        answers.append(str(minimum_time(requests, m, direct, hit, miss)))
    print('\n'.join(answers))


if __name__ == '__main__':
    main()
```
