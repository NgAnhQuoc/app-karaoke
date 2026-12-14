const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { promisify } = require('util');
const { app, dialog, shell } = require('electron');

const { updateRepository } = require('../package.json');

const run = promisify(execFile);
const SWAP_SCRIPT = `
while kill -0 "$1" 2>/dev/null; do sleep 0.3; done
mv "$2" "$4/previous.app" || exit 1
if ditto "$3" "$2"; then rm -rf "$4"; else rm -rf "$2"; mv "$4/previous.app" "$2"; fi
open "$2"
`;

function isNewerVersion(candidate, current) {
  const candidateParts = candidate.split('.').map(Number);
  const currentParts = current.split('.').map(Number);
  for (let index = 0; index < 3; index += 1) {
    const difference = (candidateParts[index] || 0) - (currentParts[index] || 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}

async function findUpdate(repository, currentVersion, arch) {
  const response = await fetch(`https://api.github.com/repos/${repository}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'karaoke-updater' },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) return null;
  const release = await response.json();
  const version = String(release.tag_name || '').replace(/^v/, '');
  if (!isNewerVersion(version, currentVersion)) return null;
  const asset = (release.assets || []).find(({ name, digest }) => name.endsWith('.zip') && name.includes(arch) && digest?.startsWith('sha256:'));
  if (!asset) return null;
  return { version, url: asset.browser_download_url, size: asset.size, sha256: asset.digest.slice('sha256:'.length) };
}

async function downloadFile(update, destination, onProgress) {
  const response = await fetch(update.url);
  if (!response.ok) throw new Error(`Tải thất bại (${response.status})`);
  const hash = crypto.createHash('sha256');
  const file = await fs.promises.open(destination, 'w');
  let received = 0;
  try {
    for await (const chunk of response.body) {
      hash.update(chunk);
      await file.write(chunk);
      received += chunk.length;
      onProgress(Math.min(1, received / update.size));
    }
  } finally {
    await file.close();
  }
  if (hash.digest('hex') !== update.sha256) throw new Error('File tải về không khớp mã kiểm tra');
}

async function readBundleId(bundle) {
  const { stdout } = await run('defaults', ['read', path.join(bundle, 'Contents', 'Info'), 'CFBundleIdentifier']);
  return stdout.trim();
}

async function prepareUpdate(update, currentBundle, onProgress) {
  const workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'karaoke-update-'));
  const zipFile = path.join(workDir, 'update.zip');
  await downloadFile(update, zipFile, onProgress);
  const extractDir = path.join(workDir, 'extracted');
  await run('ditto', ['-x', '-k', zipFile, extractDir]);
  const bundleName = (await fs.promises.readdir(extractDir)).find((name) => name.endsWith('.app'));
  if (!bundleName) throw new Error('Bản cập nhật không chứa ứng dụng');
  const newBundle = path.join(extractDir, bundleName);
  if (await readBundleId(newBundle) !== await readBundleId(currentBundle)) throw new Error('Bản cập nhật không đúng ứng dụng');
  await run('codesign', ['--verify', '--deep', newBundle]);
  return { workDir, newBundle };
}

function replaceBundleAfterExit(currentBundle, { workDir, newBundle }, processId) {
  spawn('/bin/sh', ['-c', SWAP_SCRIPT, 'karaoke-update', String(processId), currentBundle, newBundle, workDir], {
    detached: true,
    stdio: 'ignore',
  }).unref();
}

async function installUpdate(window, update) {
  const currentBundle = path.resolve(process.execPath, '..', '..', '..');
  await fs.promises.access(path.dirname(currentBundle), fs.constants.W_OK);
  const prepared = await prepareUpdate(update, currentBundle, (fraction) => window.setProgressBar(fraction));
  replaceBundleAfterExit(currentBundle, prepared, process.pid);
  app.quit();
}

async function checkForUpdates(window) {
  if (!app.isPackaged || process.platform !== 'darwin' || !updateRepository) return;
  const update = await findUpdate(updateRepository, app.getVersion(), process.arch).catch(() => null);
  if (!update || window.isDestroyed()) return;
  const { response } = await dialog.showMessageBox(window, {
    type: 'info',
    message: `Đã có phiên bản mới ${update.version}`,
    detail: `Bạn đang dùng bản ${app.getVersion()}. App sẽ tự tải, cài đặt và mở lại.`,
    buttons: ['Cập nhật ngay', 'Để sau'],
    defaultId: 0,
    cancelId: 1,
  });
  if (response !== 0) return;
  try {
    await installUpdate(window, update);
  } catch (error) {
    window.setProgressBar(-1);
    const failure = await dialog.showMessageBox(window, {
      type: 'error',
      message: 'Không cập nhật được',
      detail: error.message,
      buttons: ['Tải thủ công', 'Đóng'],
      cancelId: 1,
    });
    if (failure.response === 0) shell.openExternal(`https://github.com/${updateRepository}/releases/latest`);
  }
}

module.exports = { checkForUpdates, findUpdate, isNewerVersion, prepareUpdate, replaceBundleAfterExit };
