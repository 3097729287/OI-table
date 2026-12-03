# A. 极简主义

给定 $n$ 的质因数分解，把它的正因子从小到大编号。求有多少个 $1\le m\le n$，使其中能整除 $m$ 的因子编号构成等差数列。第二组样例有 $153600$ 个因子，可以把它们全部排好序。

## 先按最大公因数分组

设 $g=\gcd(n,m)$。一个数同时整除 $n,m$，当且仅当它整除 $g$。所以只要判断 $g$ 的**全部正因子**在 $n$ 的因子表里是否等距。

满足 $\gcd(n,m)=g$ 的 $m$ 有 $\varphi(n/g)$ 个。因为写成 $m=gx$ 后，条件恰好是 $1\le x\le n/g$ 且 $\gcd(x,n/g)=1$。其中 $g=1$ 只有一个因子，$g=n$ 包含全部因子，这两组直接贡献 $\varphi(n)+1$。

## 从第二项确定公差

把 $n$ 的因子排成 $d_0=1<d_1<\cdots<d_{D-1}=n$。这里下标从零开始，与题目编号相差 $1$，相邻编号之差相同。

对于 $1<g<n$，它的第二小因子必为它的最小质因子 $p$。若 $d_s=p$，则合法序列的下标只能是 $0,s,2s,\ldots,ts$，末项必为 $d_{ts}=g$。于是只需对输入中的每个质因子求出下标 $s$，沿公差 $s$ 扫描。

扫描到 $g=d_{ts}$ 时，维护前缀最小公倍数 $L=\operatorname{lcm}(d_0,d_s,\ldots,d_{ts})$。这个前缀恰好列出 $g$ 的所有因子，当且仅当以下两个条件成立。

1. $L=g$。前缀已经包含 $g$，所以这个等式等价于前缀中每一项都整除 $g$。
2. $t+1=\tau(g)$，其中 $\tau(g)$ 是 $g$ 的正因子个数。前缀中的 $t+1$ 个数互不相同，数量相等便说明没有遗漏。

两项都满足时，把 $\varphi(n/g)$ 加入答案。每个合法的 $g>1$ 都唯一确定了第二项和末项，所以扫描覆盖所有候选，且每组只会贡献一次。若 $L$ 已达到 $n$，后续前缀的最小公倍数也都是 $n$，可以结束当前扫描。

## 样例走读

$n=20$ 的因子依次是 $1,2,4,5,10,20$。例如 $g=5$ 对应下标 $0,3$，这组的两个数 $m=5,15$ 都合法。唯一不合法的组是 $g=10$，其因子 $1,2,5,10$ 对应下标 $0,1,3,4$，相邻差为 $1,2,1$。这一组只有 $m=10$，故答案为 $20-1=19$。

## 复杂度与实现

生成全部因子后排序用时 $O(D\log D)$。设 $k$ 为不同质因子的个数，各公差互不相同，把它们从小到大排列后第 $i$ 个至少为 $i$。因此所有扫描共更新 $O(D\log(k+1))$ 次前缀最小公倍数。

只有 $L=g$ 时才需分解 $g$ 来算 $\tau(g)$。同一公差下，两次命中的末项严格递增，前一个是后一个的因子，因此每次至少翻倍，最多命中 $\lfloor\log_2 n\rfloor$ 次。利用输入给出的质数即可算出 $\tau(g)=\prod(e_i+1)$，以及 $\varphi(q)=q\prod_{p\mid q}(1-1/p)$。

在本题 $k\le15,\ n<2^{63}$ 的范围内，每组总时间为 $O(D\log D)$，额外空间为 $O(D)$。前缀最小公倍数始终整除 $n$，C++ 的 64 位有符号整数足以保存结果。

同场选手记录了按最大公因数分组、枚举等差数列的思路。这里利用第二项是质因子缩小枚举范围，再用前缀最小公倍数验证每个末项。[Minuswy 的赛时记录](https://www.luogu.com.cn/article/dwnc7c81) · [Sk_sync_closer 的 A 题记录](https://www.cnblogs.com/5k-sync-closer/p/23698035)

## 参考代码

```cpp example=reference title="C++"
#include <algorithm>
#include <iostream>
#include <numeric>
#include <utility>
#include <vector>

using i64 = long long;
using Factors = std::vector<std::pair<i64, int>>;

i64 totient(i64 value, const Factors& factors) {
    i64 result = value;
    for (const auto& [prime, exponent] : factors) {
        if (value % prime == 0) {
            result -= result / prime;
        }
    }
    return result;
}

int divisor_count(i64 value, const Factors& factors) {
    int count = 1;
    for (const auto& [prime, exponent] : factors) {
        if (value == 1) break;
        int power = 0;
        while (value % prime == 0) {
            value /= prime;
            ++power;
        }
        count *= power + 1;
    }
    return count;
}

i64 solve(const Factors& factors) {
    std::vector<i64> divisors{1};
    for (const auto& [prime, exponent] : factors) {
        int previous_size = static_cast<int>(divisors.size());
        i64 power = 1;
        for (int e = 1; e <= exponent; ++e) {
            power *= prime;
            for (int j = 0; j < previous_size; ++j) {
                divisors.push_back(divisors[j] * power);
            }
        }
    }
    std::sort(divisors.begin(), divisors.end());
    i64 n = divisors.back();
    int size = static_cast<int>(divisors.size());

    // gcd = 1 and gcd = n always qualify.
    i64 answer = totient(n, factors) + 1;
    for (const auto& [prime, exponent] : factors) {
        int step = static_cast<int>(std::lower_bound(divisors.begin(), divisors.end(), prime)
                                    - divisors.begin());
        i64 prefix_lcm = 1;
        for (int index = step; index < size - 1; index += step) {
            i64 d = divisors[index];
            prefix_lcm = std::lcm(prefix_lcm, d);
            if (prefix_lcm == n) break;
            if (prefix_lcm == d && divisor_count(d, factors) == index / step + 1) {
                answer += totient(n / d, factors);
            }
        }
    }
    return answer;
}

int main() {
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);
    int tests;
    std::cin >> tests;
    while (tests--) {
        int k;
        std::cin >> k;
        Factors factors(k);
        for (auto& [prime, exponent] : factors) {
            std::cin >> prime >> exponent;
        }
        std::cout << solve(factors) << '\n';
    }
}
```

```python example=reference title="Python"
import sys
from bisect import bisect_left
from math import lcm


def totient(value, factors):
    result = value
    for prime, _ in factors:
        if value % prime == 0:
            result -= result // prime
    return result


def divisor_count(value, factors):
    count = 1
    for prime, _ in factors:
        if value == 1:
            break
        exponent = 0
        while value % prime == 0:
            value //= prime
            exponent += 1
        count *= exponent + 1
    return count


def solve(factors):
    divisors = [1]
    for prime, exponent in factors:
        powers = [prime ** i for i in range(exponent + 1)]
        divisors = [power * d for power in powers for d in divisors]
    divisors.sort()
    n = divisors[-1]

    # gcd = 1 and gcd = n always qualify.
    answer = totient(n, factors) + 1
    for prime, _ in factors:
        step = bisect_left(divisors, prime)
        prefix_lcm = 1
        for index in range(step, len(divisors) - 1, step):
            d = divisors[index]
            prefix_lcm = lcm(prefix_lcm, d)
            if prefix_lcm == n:
                break
            if prefix_lcm == d and divisor_count(d, factors) == index // step + 1:
                answer += totient(n // d, factors)
    return answer


def main():
    data = iter(map(int, sys.stdin.buffer.read().split()))
    answers = []
    for _ in range(next(data)):
        k = next(data)
        factors = [(next(data), next(data)) for _ in range(k)]
        answers.append(str(solve(factors)))
    print('\n'.join(answers))


if __name__ == '__main__':
    main()
```
