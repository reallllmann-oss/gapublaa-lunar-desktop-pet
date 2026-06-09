const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const metaPath = path.join(root, 'app-metadata.json');
const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : {};
console.log({
  name: meta.appName || pkg.appName || pkg.name,
  version: pkg.version,
  author: meta.author || pkg.author,
  copyright: meta.copyright || pkg.copyright,
  license: meta.license || pkg.license
});
