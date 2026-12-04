# D. 前缀极值

给定 $n,a,b,k$，求恰有 $a$ 个前缀最大值、$b$ 个前缀最小值的排列中，字典序最大者的第 $k$ 项。$n$ 可以达到 $10^9$，只要确定每一段的起点和方向，就能直接计算答案。

## 什么时候有解

首项同时是前缀最大值和最小值，其余每个位置至多贡献其中一种。两类位置合计占用 $a+b-1$ 个不同的位置，所以 $a+b-1>n$ 时无解。

还有一种无解情况。若 $n>1$，第二项与首项大小不同，必定产生一个新的前缀极值，因此 $a=b=1$ 无解。$n=1$ 时唯一的排列为 $[1]$。下面的构造覆盖其余所有情况。

## 怎样让字典序最大

**当 $b\ge 2$ 时**，首项之后还需要 $a-1$ 个更大的数刷新最大值，因此首项最多为 $n-a+1$。取到这个上界后，比它大的数恰好有 $a-1$ 个，每个都必须刷新最大值，只能按升序出现。在它们中间插入较小的数只会让首个不同的位置变小，因此最优排列以 $n-a+1,n-a+2,\ldots,n$ 开头。

此时剩下 $1$ 到 $n-a$，它们都小于首项，还需要产生 $b-1$ 个前缀最小值。把剩余数中最大的 $b-2$ 个依次填入，每次选的都是可用的最大值，同时各产生一个前缀最小值。由 $n-a\ge b-1$ 可知，这些数都大于 $1$。

现在只差最后一个前缀最小值，而所有剩余数都比当前最小值小。下一项必须填 $1$，否则下一项和后面的 $1$ 会各刷新一次最小值。填完 $1$ 后，最大值 $n$ 和最小值 $1$ 都已出现，余数全部降序排列即可。由此每一步都取到了仍能完成构造的最大值。

**当 $b=1$ 时**，首项必须为 $1$，否则后面出现 $1$ 时会多出一个前缀最小值。若 $n>1$，还需刷新 $a-1$ 次最大值，所以第二项至多为 $n-a+2$。取到上界后，同理依次放入 $n-a+2,\ldots,n$，再把其余数降序填完。例如 $n=6,a=3,b=1$ 时得到 $[1,5,6,4,3,2]$。

## 直接求第 $k$ 项

设 $s$ 为 $1$ 的位置。$b=1$ 时 $s=1$，$b\ge 2$ 时 $s=a+b-1$。通过无解判定后，按表中顺序返回第一个满足条件的结果。

| 条件 | 第 $k$ 项 | 所在部分 |
| --- | --- | --- |
| $k=s$ | $1$ | 最后一个前缀最小值 |
| $k\le a$ | $n-a+k$ | 连续上升至 $n$ 的一段 |
| $k<s$ | $n-k+1$ | 放入 $1$ 之前的降序段 |
| 其余位置 | $n-k+2$ | 放入 $1$ 之后的降序段 |

例如样例中 $n=4,a=2,b=2$，开头是 $3,4$，还差一个前缀最小值，第三项必须取 $1$，最后填 $2$。排列为 $[3,4,1,2]$，对应样例的前四个输出。

每组时间复杂度和额外空间复杂度均为 $O(1)$，总时间复杂度为 $O(T)$。

## 参考

参赛选手 lizihan250 的复盘给出了分段构造的思路，并指出 $b=1$ 和 $a=b=1$ 的边界情况。[《2026 ICPC 沈阳站 游记：记忆回响》](https://www.luogu.com.cn/article/hiz7yp4u)

## 参考代码

```cpp example=reference title="C++"
#include <iostream>

int kth_value(int n, int a, int b, int k) {
    if (a + b - 1 > n || (n > 1 && a == 1 && b == 1)) return -1;

    const int one_position = (b == 1 ? 1 : a + b - 1);
    if (k == one_position) return 1;
    if (k <= a) return n - a + k;
    if (k < one_position) return n - k + 1;
    return n - k + 2;
}

int main() {
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);

    int tests;
    std::cin >> tests;
    while (tests--) {
        int n, a, b, k;
        std::cin >> n >> a >> b >> k;
        std::cout << kth_value(n, a, b, k) << '\n';
    }
}
```

```python example=reference title="Python"
import sys


def kth_value(n, a, b, k):
    if a + b - 1 > n or (n > 1 and a == b == 1):
        return -1

    one_position = 1 if b == 1 else a + b - 1
    if k == one_position:
        return 1
    if k <= a:
        return n - a + k
    if k < one_position:
        return n - k + 1
    return n - k + 2


def main():
    read = sys.stdin.buffer.readline
    for _ in range(int(read())):
        n, a, b, k = map(int, read().split())
        print(kth_value(n, a, b, k))


if __name__ == '__main__':
    main()
```
