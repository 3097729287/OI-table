# H. 完美谜题

给定 $n$ 辆互不攻击的车，每辆车的颜色各不相同。给棋盘的所有格子涂色，使每种颜色的区域四连通，且与任意一行、一列的交集都是连续区间或空集。要求按颜色各放一辆车时，题目给定的摆法是唯一解。

## 按行扩展颜色

按车所在行从上到下处理。设第 $r$ 行的车在第 $c_r$ 列，处理它时激活第 $c_r$ 列。以这辆车所在格为起点做四方向 DFS，只进入前 $r$ 行中列已激活的空格，每到一个空格就立即涂上这辆车的颜色。

## 为什么能涂满棋盘并保持每种颜色的凸四连通？

把相邻的已激活列划成若干连续段。每轮结束后，同一段的各列都恰好从顶端涂满到同一高度。这里的高度只计算已处理的颜色，后续车所在的列尚未激活。初始没有激活列，性质成立。

第 $r$ 轮激活 $c_r$ 时，它会和左右紧邻的旧列段合并。设左右旧段的高度分别为 $h_L,h_R$，任一侧可以没有旧段。前 $r$ 行中，新段里可扩展的格子形状如下。

- 中间的 $c_r$ 列包含第 $1$ 到第 $r$ 行，末格就是本轮的起点。
- 左段的每列包含第 $h_L+1$ 到第 $r$ 行，右段同理，从第 $h_R+1$ 行开始。

旧段的高度都小于 $r$，所以这些格子通过第 $r$ 行连成一个四连通区域，DFS 会全部染色。新段两侧若还有活跃列段，中间一定隔着未激活列，DFS 无法进入。由此，新段的染色高度统一为 $r$，归纳成立。

本轮颜色在每一列都是连续的。前 $r$ 行中的任一行都包含中间的 $c_r$ 列，左右旧段又分别整段出现或整段缺席，行内也是连续的。最后一轮后所有列都已激活，唯一的连续段的高度为 $n$，棋盘涂满。

## 为什么车的摆法唯一？

按给定车的位置逐行归纳。第 $r$ 轮涂出的颜色只出现在前 $r$ 行，列也只属于 $c_1,\ldots,c_r$。在任意合法摆法中，前 $r-1$ 辆车已经分别占用了行 $1,\ldots,r-1$ 和列 $c_1,\ldots,c_{r-1}$。因此，第 $r$ 辆车只能放在 $(r,c_r)$。这个论证也覆盖 $r=1$，故所有车都被依次固定在题目给定的位置。

## 样例

题面样例中的车从上到下位于第 $1,3,2,4$ 列，颜色依次是 `1`、`3`、`4`、`2`。前两轮激活第 $1$、$3$ 列，得到两个分开的列段。第三轮激活第 $2$ 列并合并两个列段，颜色 `4` 补上新段内前三行的空格。第四轮激活第 $4$ 列，颜色 `2` 填满最后的空格。程序得到以下合法涂色。

```text
1432
4432
4442
2222
```

## 复杂度

每个空格至多进栈一次，每次出栈检查四个邻格。总时间为 $O(n^2)$，空间为 $O(n^2)$。

## 参考代码

```cpp example=reference title="C++"
#include <iostream>
#include <string>
#include <utility>
#include <vector>

int main() {
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);

    int n;
    std::cin >> n;
    std::vector<std::string> board(n);
    std::vector<int> rook_column(n);
    for (int row = 0; row < n; ++row) {
        std::cin >> board[row];
        rook_column[row] = static_cast<int>(board[row].find_first_not_of('.'));
    }

    constexpr int directions[][2] = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}};
    std::vector<bool> active_column(n);
    std::vector<std::pair<int, int>> pending;
    for (int row = 0; row < n; ++row) {
        int col = rook_column[row];
        char color = board[row][col];
        active_column[col] = true;
        pending.emplace_back(row, col);

        while (!pending.empty()) {
            auto [x, y] = pending.back();
            pending.pop_back();
            for (const auto& direction : directions) {
                int next_row = x + direction[0];
                int next_col = y + direction[1];
                if (next_row < 0 || next_row > row || next_col < 0 || next_col >= n) {
                    continue;
                }
                if (!active_column[next_col] || board[next_row][next_col] != '.') {
                    continue;
                }
                board[next_row][next_col] = color;
                pending.emplace_back(next_row, next_col);
            }
        }
    }

    for (const std::string& line : board) {
        std::cout << line << '\n';
    }
}
```

```python example=reference title="Python"
import sys
input=sys.stdin.readline

dirs=[(1,0),(-1,0),(0,1),(0,-1)]

def solve():
    n=int(input())
    mat=[list(input().strip()) for _ in range(n)]

    stack=[]
    for i in range(n):
        for j in range(n):
            if mat[i][j]==".":continue
            stack.append((i,j))

    row=[False]*n
    col=[False]*n
    for i,j in stack:
        v=mat[i][j]
        row[i]=col[j]=True
        st=[(i,j)]
        while st:
            i,j=st.pop()
            for di,dj in dirs:
                ui,uj=di+i,dj+j
                if ui<0 or uj<0 or ui>=n or uj>=n or mat[ui][uj]!=".":continue
                if not (row[ui] and col[uj]):continue
                mat[ui][uj]=v
                st.append((ui,uj))

    for row in mat:
        print("".join(row))
solve()
```

```python example=reference title="Python (GPT6.2 Astra)"
import sys


def solve():
    input = sys.stdin.readline
    n = int(input())
    board = [['.'] * n for _ in range(n)]
    height = [0] * n  # 每列从顶端开始，已经染色的格子数

    for row in range(n):
        line = input().strip()
        col = next(j for j, ch in enumerate(line) if ch != '.')
        color = line[col]

        # 激活这一列，向两侧合并相邻的已激活列段。
        left = right = col
        while left > 0 and height[left - 1] > 0:
            left -= 1
        while right + 1 < n and height[right + 1] > 0:
            right += 1

        # 旧列段各自高度相同，只补空格，不覆盖已有颜色。
        for j in range(left, right + 1):
            for i in range(height[j], row + 1):
                board[i][j] = color
            height[j] = row + 1

    sys.stdout.write('\n'.join(''.join(row) for row in board) + '\n')


if __name__ == '__main__':
    solve()
```
