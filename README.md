# PureRadar — 烧饼社区关键词雷达

> 专为 [烧饼社区 (linux.sb)](https://linux.sb/) 打造的极简 Apple 风格后台关键词监听浏览器扩展。无需常驻网页，发现匹配新帖第一时间弹出桌面系统通知，点击直达原帖。

## 核心特性

- **后台静默监听**：基于 Manifest V3 `chrome.alarms` 定时后台检测最新发帖流（`linux.sb/index.php?sort=post`），不加载图片/CSS/JS、不渲染 DOM，检测完成即休眠，几乎零 CPU 与内存占用。
- **三档检测频率**：支持 **30s / 1m / 2m**（默认 1m）一键切换，日常省流、蹲福利/红包切 30s 刚刚好。
- **实时桌面弹窗通知**：命中关键词立即弹出系统级桌面通知 + 扩展图标红点未读角标，点击通知直接打开对应帖子。
- **智能去重与防误报**：首次启动自动建立基线并跳过置顶旧帖，仅对真正新发布的匹配帖子推送提醒，绝不刷屏。
- **纯本地隐私安全**：关键词与命中记录全部存储在本地 `chrome.storage.local`，不上传任何数据，零第三方统计。

## 安装使用

### 方式一：油猴 / 脚本猫一键安装（最省事）
已安装 **Tampermonkey（油猴）**、**ScriptCat（脚本猫）** 或 **Violentmonkey** 的用户，直接点击下方任意链接即可自动弹出安装界面：

- 🚀 **GitHub Raw 一键安装**：[点击安装 PureRadar.user.js](https://raw.githubusercontent.com/sunshineBoy-code/PureRadar/main/userscript/PureRadar.user.js)
- ⚡ **国内加速镜像安装（jsDelivr）**：[点击安装 PureRadar.user.js](https://cdn.jsdelivr.net/gh/sunshineBoy-code/PureRadar@main/userscript/PureRadar.user.js)

> 说明：脚本版只要浏览器保持至少一个 `linux.sb` 标签页开启（可挂后台）即可自动监听并弹桌面通知，多标签页内置防重锁，不会重复弹窗；如需**完全不打开网页也能后台监听**，推荐使用下方 Chrome/Edge 扩展版。

### 方式二：Chrome / Edge 浏览器扩展版（支持纯后台免开网页）
1. 前往本仓库 [Releases](https://github.com/sunshineBoy-code/PureRadar/releases) 页面，下载最新版 `PureRadar-v1.0.0.zip` 并解压。
2. 打开 Chrome / Edge 浏览器，地址栏输入 `chrome://extensions/`（或 `edge://extensions/`）。
3. 开启右上角 **开发者模式**，点击 **加载已解压的扩展程序**，选择解压后的文件夹即可。

### 方式三：克隆源码加载
```bash
git clone https://github.com/sunshineBoy-code/PureRadar.git
```
在浏览器扩展管理页开启开发者模式，直接加载该项目目录即可使用。

## 校验值（v1.0.0）

| 文件名 | 大小 | SHA-256 |
| --- | --- | --- |
| `PureRadar-v1.0.0.zip` | 22,662 bytes | `b675d8212cf95e9b0f223e3549aa375a79cb446bc26c49b63b379b72da3f191a` |

## 相关项目

- [PureSB](https://github.com/sunshineBoy-code/PureSB) — 烧饼社区多主题美化与增强插件（Apple / 纸墨 / 极客暗黑等 6 大主题）

## 开源协议

[MIT License](./LICENSE) © sunshineBoy
