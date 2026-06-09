const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const configPath = path.join(root, 'release-config.json');
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const errors = [];

if (config.mode !== 'release') errors.push('release-config.json 的 mode 必须是 release');
if (config.animationConfirmed !== true) errors.push('animationConfirmed 必须为 true');
if (!Array.isArray(config.animations) || config.animations.length === 0) errors.push('animations 不能为空');
if (!Array.isArray(config.gifActions) || config.gifActions.length === 0) errors.push('gifActions 不能为空');

for (const fileName of config.animations || []) {
  const assetPath = path.join(root, 'assets', fileName);
  if (!fs.existsSync(assetPath)) errors.push(`缺少内置动画资源：assets/${fileName}`);
}

const enabledActions = (config.gifActions || [])
  .filter((item) => item.enabled !== false)
  .sort((a, b) => (a.order || 0) - (b.order || 0))
  .map((item) => item.fileName);

if (JSON.stringify(enabledActions) !== JSON.stringify(config.animations)) {
  errors.push('gifActions 启用顺序与 animations 不一致');
}

if (errors.length) {
  console.error('发布配置校验失败：');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log('发布配置校验通过：release-config.json 已确认是客户发布模式。');
