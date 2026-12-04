# J. 豺狼座 I

每次查询给出一个子数组 $[l,r]$。位的优先顺序任意排列，比较两个数时，在第一个不同的位上取值为 $0$ 的数排在前面。如果一个数在所有位顺序下的名次都相同，就称它为锚定值。询问要求统计区间里的锚定值个数。

## 锚定值的判定

把一个数看成所有 $1$ 位组成的集合。若 $x$ 和 $y$ 的集合存在包含关系，称两者可比，代码中用 `(x & y) == x || (x & y) == y` 判断。可比且不同的两个数，在所有不同位上都是同一个数取 $0$，所以它们的相对顺序固定。

固定一个数 $x$，考虑两种位顺序。

- 把 $x$ 取 $0$ 的位全放在前面。每个与 $x$ 不可比的 $y$ 都至少在其中一位取 $1$，因此都排在 $x$ 后面。
- 把 $x$ 取 $1$ 的位全放在前面。每个与 $x$ 不可比的 $y$ 都至少在其中一位取 $0$，因此都排在 $x$ 前面。

可比的数在这两种位顺序下与 $x$ 的相对位置相同，所以 $x$ 在第二种顺序下的名次恰好多出区间内与它不可比的数的个数。于是，$x$ 是锚定值当且仅当它与区间内所有数都可比。样例的第一个区间中，$0$ 的位集合为空，与所有数都可比。$3$ 与 $4,5,6$ 都不可比，上面两种位顺序分别使它排在第 $4$ 位和第 $7$ 位。

## 双向扫描

下标从 $0$ 开始，记 $L_i$ 为 $i$ 左侧最近的、与 $a_i$ 不可比的位置，没有则记为 $-1$。对于包含 $i$ 的查询 $[l,r]$，左半边全部可比等价于 $L_i<l$。

**从右往左求 $L_i$。** 维护还没有找到左侧不可比位置的下标。扫到 $p$ 时，将 $a_p$ 与每个候选 $a_i$ 比较。若两者不可比，设 $L_i=p$ 并移除 $i$。因为 $p+1,\ldots,i-1$ 都已扫过，$p$ 就是最近的冲突位置。保留其余候选，再加入 $p$。

**从左往右处理查询。** 把查询按右端点分组。扫到 $r$ 时，移除所有与 $a_r$ 不可比的候选，再将 $r$ 加入候选。此时留下的每个 $i$ 都与区间 $(i,r]$ 里的所有数可比。移除 $i$ 时遇到的冲突也会出现在任何包含 $i$ 且右端点继续往后的查询中，因此 $i$ 无需再次加入。对当前组中的查询 $[l,r]$，倒序遍历候选，遇到 $i<l$ 就终止。每个满足 $L_i<l$ 的候选都符合两侧的要求，计入答案。

## 复杂度

每次加入新下标前，都已移除与它不可比的候选。因此两次扫描各自的候选始终两两可比，按集合大小排序便是一条包含链。题目保证信号互不相同，链上的集合大小严格递增，只能取 $0,1,\ldots,m$ 中的值，所以候选至多有 $m+1$ 个。

每次扫描处理一个位置用 $O(m)$ 时间，每个查询也用 $O(m)$ 时间，总时间为 $O((n+q)m)$，额外空间为 $O(n+q)$。信号用 64 位无符号整数保存，按位与可以直接比较最多 $60$ 位的信号。

## 参考代码

```cpp example=reference title="C++"
#include <algorithm>
#include <cstdint>
#include <iostream>
#include <vector>

using Signal = std::uint64_t;

struct Query {
    int left;
    int id;
};

bool comparable(Signal x, Signal y) {
    const Signal common = x & y;
    return common == x || common == y;
}

template <typename OnRemove>
void extend_chain(std::vector<int>& active, const std::vector<Signal>& values,
                  int i, OnRemove on_remove) {
    const Signal x = values[i];
    const auto end = std::remove_if(active.begin(), active.end(), [&](int j) {
        if (comparable(x, values[j])) return false;
        on_remove(j);
        return true;
    });
    active.erase(end, active.end());
    active.push_back(i);
}

int main() {
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);

    int n, m, q;
    std::cin >> n >> m >> q;

    std::vector<Signal> values(n);
    for (Signal& x : values) std::cin >> x;

    std::vector<std::vector<Query>> queries(n);
    for (int id = 0; id < q; ++id) {
        int left, right;
        std::cin >> left >> right;
        queries[right - 1].push_back({left - 1, id});
    }

    std::vector<int> active;
    active.reserve(std::min(n, m + 1));
    std::vector<int> left_bad(n, -1);
    for (int i = n - 1; i >= 0; --i) {
        extend_chain(active, values, i, [&](int j) { left_bad[j] = i; });
    }

    active.clear();
    std::vector<int> answers(q);
    for (int right = 0; right < n; ++right) {
        extend_chain(active, values, right, [](int) {});
        for (const Query& query : queries[right]) {
            int count = 0;
            for (auto it = active.rbegin(); it != active.rend(); ++it) {
                const int i = *it;
                if (i < query.left) break;
                if (left_bad[i] < query.left) ++count;
            }
            answers[query.id] = count;
        }
    }

    for (int answer : answers) std::cout << answer << '\n';
}
```

```python example=reference title="Python"
import sys
input=sys.stdin.readline

def solve():
    n,_,q=map(int,input().split())
    nums=[*map(int,input().split())]

    qu=[[] for _ in range(n)]
    ans=[0]*q
    for _ in range(q):
        l,r=map(int,input().split());l-=1;r-=1
        qu[r].append((l,_))

    active=[]
    L=[-1]*n
    for r in range(n-1,-1,-1):
        keep=[]
        x=nums[r]
        for i in active:
            y=nums[i]
            com=x&y
            if com==x or com==y:
                keep.append(i)
            else:
                L[i]=r
        keep.append(r)
        active=keep
    #print(L)
    active=[]
    for r in range(n):
        x=nums[r]
        keep=[]
        for i in active:
            y=nums[i]
            com=x&y
            if com==x or com==y:
                keep.append(i)
        keep.append(r)
        active=keep
        for l,_ in qu[r]:
            cnt=0
            for i in reversed(active):
                if i<l:break
                if L[i]<l:cnt+=1
            ans[_]=cnt
    print(*ans,sep="\n")

solve()
```

```python example=reference title="Python (GPT6.2 Astra)"
import sys


def solve():
    read = sys.stdin.buffer.readline
    n, _, q = map(int, read().split())
    a = list(map(int, read().split()))

    queries = [[] for _ in range(n)]
    for qi in range(q):
        l, r = map(int, read().split())
        l -= 1
        r -= 1
        queries[l].append((r, qi))

    def nearest_bad(order, missing):
        bad = [missing] * n
        active = []

        for j in order:
            x = a[j]
            keep = []
            for i in active:
                y = a[i]
                common = x & y
                if common == x or common == y:
                    keep.append(i)
                else:
                    bad[i] = j
            keep.append(j)
            active = keep

        return bad

    L = nearest_bad(range(n - 1, -1, -1), -1)  # 无左坏点记为 -1
    R = nearest_bad(range(n), n)              # 无右坏点记为 n

    # 0 下标树状数组：用差分实现区间加、单点查。
    bit = [0] * n

    def add(pos, delta):
        while pos < n:
            bit[pos] += delta
            pos |= pos + 1

    def range_add(left, right, delta):
        add(left, delta)
        add(right + 1, -delta)

    def point_query(pos):
        total = 0
        while pos >= 0:
            total += bit[pos]
            pos = (pos & (pos + 1)) - 1
        return total

    # 位置 i 从 l = L[i] + 1 开始生效。
    starts = [[] for _ in range(n)]
    for i in range(n):
        starts[L[i] + 1].append(i)

    ans = [0] * q
    for l in range(n):
        # l 刚越过位置 l - 1，撤销该位置的贡献。
        if l > 0:
            i = l - 1
            range_add(i, R[i] - 1, -1)

        # 加入从当前 l 开始生效的位置。
        for i in starts[l]:
            range_add(i, R[i] - 1, 1)

        for r, qi in queries[l]:
            ans[qi] = point_query(r)

    sys.stdout.write("\n".join(map(str, ans)) + "\n")


if __name__ == "__main__":
    solve()
```
