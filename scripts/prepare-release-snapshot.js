const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const configPath = path.join(root, 'release-config.json');
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

config.mode = 'release';
config.animationConfirmed = true;
config.releaseMeta = {
  ...(config.releaseMeta || {}),
  packageMode: 'release',
  preparedAt: new Date().toISOString(),
  note: 'GitHub 发布快照：客户版本默认加载，作者面板隐藏。'
};

fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
console.log('已更新 release-config.json 为发布快照。');
