# 致谢与第三方代码出处

本项目部分功能的思路与实现参考了以下开源项目（均为 MIT 许可）：

## margrop/wrong-notebook（小马错题本）

- 仓库：https://github.com/margrop/wrong-notebook
- 借鉴内容：
  - **错题「动画讲解」**：`src/lib/svg-animation.ts` 的 SVG 净化 / SMIL 时间轴解析 / 讲解稿 metadata 约定 / sandbox iframe 文档构造，`src/components/svg-animation-player.tsx` 的播放器交互（原生 SMIL 时间轴、全屏兜底），`src/lib/ai/svg-animation-prompt.ts` 的提示词结构；后续语音讲解（TTS 缓存、浏览器朗读、云端语音）也在此基础上裁剪实现。
  - 具体文件头注释中标有「参考 margrop/wrong-notebook」字样。
- 许可（MIT）：

```
MIT License

Copyright (c) 2025 wttwins
Copyright (c) 2026 margrop

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
