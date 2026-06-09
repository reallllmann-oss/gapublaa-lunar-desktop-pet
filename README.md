# Lunar Desktop Pet

> **License / 版权声明**  
> 本项目仅供学习、交流、作品展示和个人非商业使用。未经作者书面授权，禁止任何商业用途、售卖、二次打包销售或去除作者信息后重新发布。  
> This project is for learning, communication, portfolio display, and personal non-commercial use only. Commercial use is prohibited without prior written permission from the author.


![Lunar Desktop Pet](docs/images/project-card.png)

> 一个透明、置顶、可互动的跨平台桌面宠物。  
> A transparent GIF-powered desktop pet for macOS and Windows.

Lunar Desktop Pet 是一个使用 Electron 构建的桌面宠物应用，支持 GIF 动作、鼠标悬停互动、气泡文案、右键菜单、拖拽缩放、作者模式与发布模式隔离。项目重点处理了透明窗口鼠标穿透、Windows / macOS 交互差异、GIF 尺寸自适应和发布配置快照等桌面应用细节。

> **版权说明**：本仓库目前按作品展示整理，应用代码与内置素材保留版权。请先阅读 [LICENSE](LICENSE)。如果你计划将其完全开源，可再切换为 MIT / Apache-2.0 等开源许可证。

---

## 功能特性

- **透明桌宠窗口**：无边框、置顶、透明背景。
- **GIF 动作系统**：支持待机、悬停、点击、睡觉、下班等动作配置。
- **鼠标悬停互动**：鼠标移到宠物上自动触发 hover 动作。
- **气泡文案**：支持自动气泡和点击气泡，尺寸自适应。
- **右键菜单**：支持气泡文案开关和退出应用。
- **拖拽缩放**：鼠标移入后显示右下角缩放拖拽点。
- **自由拖动**：桌宠可移动到屏幕边缘，支持多显示器。
- **作者 / 发布模式**：作者工具只在 author 模式可见；release 模式隐藏 GIF 编辑与调试入口。
- **发布快照**：通过 `release-config.json` 保证用户首次安装后的默认 GIF、大小、位置和气泡配置一致。
- **跨平台支持**：macOS / Windows 均可运行。

---

## 功能展示

### 桌宠、气泡与缩放

![桌宠总览](docs/images/desktop-pet-overview.png)

### 右键菜单

![右键菜单](docs/images/context-menu.png)

### 设置面板

![设置面板](docs/images/settings-panel.png)

### GIF 动作管理 / 作者预览面板

> 该面板仅用于作者打包前确认动作。Release 版本默认隐藏，不会展示给普通用户。

![GIF 动作管理](docs/images/gif-manager.png)

### 动作 GIF 演示

| 待机 | 悬停 | 点击 |
| --- | --- | --- |
| ![idle](docs/demo/desktop-pet-idle.gif) | ![hover](docs/demo/desktop-pet-hover.gif) | ![love](docs/demo/action-love.gif) |

---

## 平台支持

| 平台 | 状态 | 说明 |
| --- | --- | --- |
| macOS Apple Silicon | 支持 | 推荐使用 DMG 安装包 |
| macOS Intel | 未完全验证 | 可自行调整构建架构 |
| Windows x64 | 支持 | 推荐便携版 ZIP / EXE |
| Linux | 暂未支持 | Roadmap 中可考虑 |

---

## 安装方式

### 普通用户

请到 GitHub Releases 下载对应系统的安装包：

- macOS：下载 `.dmg`，打开后拖入 `Applications`。
- Windows：下载 `win32-x64-release-portable.zip`，完整解压后双击 `Lunar Desktop Pet.exe`。

> 不建议从 ZIP 压缩包内部直接双击运行 Windows 版本，请先完整解压。

### 开发者本地运行

```bash
npm install
npm run dev
```

---

## 使用说明

- **移动桌宠**：按住桌宠主体拖动。
- **缩放桌宠**：鼠标移到桌宠上，拖动右下角缩放点。
- **气泡文案**：单击桌宠显示气泡。
- **动作菜单**：双击桌宠打开动作菜单。
- **右键菜单**：右键桌宠，可切换气泡文案或退出。
- **设置面板**：点击桌宠旁边的设置按钮。
- **作者 GIF 管理**：仅 author 模式可见，用于发布前确认 GIF 动作和顺序。

---

## 作者模式与发布模式

应用使用两套模式：

```json
{
  "mode": "author"
}
```

```json
{
  "mode": "release"
}
```

- `author`：用于开发阶段，显示 GIF 动作管理、预览、刷新和发布确认工具。
- `release`：用于客户版本，隐藏作者编辑面板和调试入口。

发布版本内置：

```text
release-config.json
```

该文件会决定用户首次安装后的默认状态，包括：

- GIF 列表；
- GIF 顺序；
- 默认动作；
- 桌宠大小；
- 默认位置；
- 气泡配置；
- 气泡文案开关；
- 默认文案。

发布前建议执行：

```bash
npm run verify:release
```

---

## 开发与打包命令

```bash
# 安装依赖
npm install

# 本地运行
npm run dev

# 查看应用版权 / about 信息
npm run about

# 准备发布快照，不会自动打包
npm run prepare:release

# 校验发布配置
npm run verify:release

# macOS DMG
npm run pack:mac

# Windows 便携版 EXE
npm run pack:win

# Windows NSIS 安装器，如需要
npm run pack:win:installer
```

> 打包不会自动执行。请先确认发布快照，再手动运行对应打包命令。

---

## GitHub Releases 发布建议

源码仓库不要提交安装包。安装包建议上传到 GitHub Releases。

建议上传：

- `Lunar Desktop Pet-1.0.0-arm64-release.dmg`
- `Lunar Desktop Pet-1.0.0-win32-x64-release-portable.zip`

Release 内容建议写清楚：

- 新增功能；
- 修复内容；
- 支持平台；
- 安装说明；
- 是否为 release 模式；
- 是否隐藏作者工具。

发布说明模板见：

```text
.github/RELEASE_TEMPLATE.md
```

---

## 仓库结构

```text
.
├── assets/                  # 内置 GIF 动作素材
├── docs/
│   ├── demo/                # README 演示 GIF
│   ├── images/              # 功能截图 / 展示图
│   └── releases/            # 版本发布说明
├── scripts/                 # 发布校验和辅助脚本
├── main.js                  # Electron 主进程
├── pet.html                 # 桌宠窗口
├── floating.html            # 气泡 / 动作菜单浮层
├── panel.html               # 设置面板
├── gif-preview.html         # 作者 GIF 管理面板
├── release-config.json      # 发布快照配置
├── app-metadata.json        # 隐藏应用元数据 / 版权信息
├── copyright.txt            # 隐藏版权说明
├── LICENSE                  # 授权说明
├── SECURITY.md              # 上传安全说明
└── package.json             # 开发和打包命令
```

---

## 配置安全

不要上传：

- Apple Developer 证书；
- Windows 签名证书；
- 私钥、token、`.env`；
- 本地用户运行配置；
- 作者模式草稿配置；
- 调试日志；
- 打包输出的 DMG / EXE / ZIP。

详见 [SECURITY.md](SECURITY.md)。

---

## Roadmap

- [ ] 图形化主题切换
- [ ] 更多动作触发条件
- [ ] 多角色 / 多宠物支持
- [ ] 自动更新机制
- [ ] Windows 安装器签名
- [ ] Linux 实验支持
- [ ] 更完善的作者预览工作流

---

## License / Copyright

© 2026 gapublaa. All rights reserved. Personal Use Only. Commercial use is prohibited without prior written permission.

当前版本作为作品展示整理，默认保留版权。若后续决定完全开源，可将 [LICENSE](LICENSE) 替换为 MIT / Apache-2.0 等许可证。
