# L. 挑剔的编辑器 I

编辑器从空串开始。读到小写字母时，只有追加后仍然没有长度至少为 2 的回文子串，才接受这个字母。读到 `-` 时，删除当前文本的最后一个字符，空文本上的删除会被忽略。每组输出最终文本，若为空则输出 `-`。

## 为什么只看最后两个字符

任何长度至少为 2 的回文串，都包含一个长度为 2 或 3 的回文子串。对于偶数长度，中心两个字符相等，形如 `xx`。对于奇数长度，中心左右两个字符相等，中心三个字符形如 `xyx`。所以只要避开这两种短回文，就能避开所有更长的回文。

当前文本一直合法。尝试追加字母 `c` 时，原有的子串都没有变化。新出现的长度为 2 或 3 的子串只能是后缀，恰好有两种冲突。

| 与 `c` 相同的字符 | 追加后产生的回文 | 例子 |
| --- | --- | --- |
| 当前末尾字符 | 长度为 2 | `ab` 追加 `b` 得到后缀 `bb` |
| 当前倒数第二个字符 | 长度为 3 | `ab` 追加 `a` 得到后缀 `aba` |

用栈保存**已经接受且尚未删除**的文本。遇到字母时，只检查栈里存在的最后两位，任意一位和新字母相同就忽略这次输入，否则入栈。遇到 `-` 时，栈非空就弹出一个字符。删除后得到原文本的前缀，里面的每个子串原先就存在，仍然合法。由此可知，每次按键后，栈里恰好是编辑器应显示的内容。

## 样例

对 `abab-`，前两个字母得到 `ab`。第三次按键 `a` 会产生 `aba`，第四次按键 `b` 会产生 `bb`，这两次都被忽略。最后的 `-` 删除栈中的 `b`，结果为 `a`。`--` 在空文本上删除两次，最终输出一个 `-`。

## 复杂度

每个按键只需至多两次字符比较和一次栈操作。所有操作串总长为 $N$、最长一组长度为 $M$ 时，总时间为 $O(N)$，空间为 $O(M)$。两份程序都逐组读入、逐组输出，可处理题目给出的百万组短操作串。

## 参考

回文中心的判定参考了同类题 CF 464A《No to Palindromes!》的官方题解。本题把该判定应用到编辑器当前的栈顶，使退格后的下一次输入也能直接检查。[Codeforces Round 265 Editorial](https://codeforces.com/blog/entry/13694?locale=en)

## 参考代码

```cpp example=reference title="C++"
#include <iostream>
#include <string>

int main() {
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);

    int cases;
    std::cin >> cases;
    std::string commands, text;
    while (cases--) {
        std::cin >> commands;
        text.clear();
        text.reserve(commands.size());
        for (char ch : commands) {
            if (ch == '-') {
                if (!text.empty()) text.pop_back();
            } else if ((text.empty() || ch != text.back()) &&
                       (text.size() < 2 || ch != text[text.size() - 2])) {
                text.push_back(ch);
            }
        }
        if (text.empty()) std::cout << '-';
        else std::cout << text;
        std::cout << '\n';
    }
}
```

```python example=reference title="Python"
import sys


BACKSPACE = ord("-")


def edit(commands):
    text = bytearray()
    for char in commands:
        if char == BACKSPACE:
            if text:
                text.pop()
        elif text and char == text[-1]:
            continue
        elif len(text) >= 2 and char == text[-2]:
            continue
        else:
            text.append(char)
    return text


def main():
    read = sys.stdin.buffer.readline
    write = sys.stdout.buffer.write
    for _ in range(int(read())):
        text = edit(read().rstrip())
        write((text or b"-") + b"\n")


if __name__ == "__main__":
    main()
```
