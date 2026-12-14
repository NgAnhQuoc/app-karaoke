const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { version } = require('../package.json');

const projectRoot = path.join(__dirname, '..');
const sourceDir = path.join(projectRoot, 'tv-app');
const outputDir = path.join(projectRoot, 'dist', 'tv', version);
const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-tv-'));
const sourceIcon = path.join(projectRoot, 'public', 'icon-512.png');

function resizeIcon(size, fileName) {
  execFileSync('sips', ['-z', String(size), String(size), sourceIcon, '--out', path.join(stagingDir, fileName)], { stdio: 'ignore' });
}

for (const fileName of fs.readdirSync(sourceDir)) {
  fs.copyFileSync(path.join(sourceDir, fileName), path.join(stagingDir, fileName));
}
resizeIcon(80, 'icon.png');
resizeIcon(130, 'icon-large.png');

fs.writeFileSync(path.join(stagingDir, 'appinfo.json'), JSON.stringify({
  id: 'local.karaoke.tv',
  version,
  vendor: 'Karaoke',
  type: 'web',
  main: 'index.html',
  title: 'Karaoke',
  icon: 'icon.png',
  largeIcon: 'icon-large.png',
  bgColor: '#0d0b1a',
  resolution: '1920x1080',
  disableBackHistoryAPI: false,
  requiredACG: [],
}, null, 2));

fs.mkdirSync(outputDir, { recursive: true });
execFileSync(path.join(projectRoot, 'node_modules', '.bin', 'ares-package'), ['--no-minify', '-o', outputDir, stagingDir], { stdio: 'inherit' });
fs.rmSync(stagingDir, { recursive: true, force: true });
