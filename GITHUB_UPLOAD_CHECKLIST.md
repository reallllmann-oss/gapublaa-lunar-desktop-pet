# GitHub Upload Checklist

## 适合上传到仓库的文件

- `main.js`
- `pet.html`
- `floating.html`
- `panel.html`
- `gif-preview.html`
- `assets/`
- `docs/images/`
- `docs/demo/`
- `docs/releases/`
- `scripts/`
- `README.md`
- `LICENSE`
- `SECURITY.md`
- `.gitignore`
- `package.json`
- `app-metadata.json`
- `copyright.txt`
- `release-config.json`
- `.github/RELEASE_TEMPLATE.md`

## 不要上传到源码仓库的文件

- `node_modules/`
- `dist/`, `build/`, `release/`, `out/`
- `.dmg`, `.exe`, `.msi`, `.zip` 安装包
- Apple Developer 证书
- Windows 签名证书
- 私钥、token、`.env`
- 本地用户配置目录
- 作者草稿配置
- 调试日志

## GitHub Releases 应上传

- macOS DMG：`Lunar Desktop Pet-<version>-arm64-release.dmg`
- Windows ZIP：`Lunar Desktop Pet-<version>-win32-x64-release-portable.zip`

不要把安装包提交到 git 仓库正文。

## Release Snapshot 检查

发布前运行：

```bash
npm run verify:release
```

确认：

- `release-config.json` 的 `mode` 是 `release`
- 作者 GIF 编辑面板在 Release 模式隐藏
- GIF 动作顺序已确认
- 内置素材完整
- 用户首次安装状态一致

## 版权声明检查

- README 顶部包含 Personal Use Only / 禁止商用声明
- LICENSE 为自定义 All Rights Reserved / Personal Use Only 协议
- GitHub Release 说明包含 Commercial use is prohibited
- 安装包 About / metadata 包含禁止商用信息
- 普通用户界面不显示水印
