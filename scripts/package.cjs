'use strict';

// Run npm run build first. Each package is built from a fixed allowlist of
// runtime files. Development dependencies, API credentials and user data
// never enter the archive.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { readZip, writeZip, unpack, pack } = require('../desktop/zip.cjs');
const { makeIcons } = require('../desktop/icons.cjs');
const project = require('../package.json');
const checksums = require('electron/checksums.json');

const root = path.resolve(__dirname, '..');
const cache = path.join(root, 'node_modules', '.cache');
const releases = path.join(root, 'releases');
const targets = { 'win32-x64': 'Windows-x64', 'darwin-arm64': 'macOS-arm64', 'darwin-x64': 'macOS-x64' };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = name => fs.readFileSync(path.join(root, name));

async function electronZip(target) {
  const version = project.devDependencies.electron;
  const file = 'electron-v' + version + '-' + target + '.zip';
  const location = path.join(cache, file);
  fs.mkdirSync(cache, { recursive: true });
  let content;
  if (fs.existsSync(location)) {
    content = fs.readFileSync(location);
  } else {
    console.log('Downloading ' + file);
    const url = 'https://github.com/electron/electron/releases/download/v' + version + '/' + file;
    const r = await fetch(url, { signal: AbortSignal.timeout(300000) });
    if (!r.ok) throw new Error('Electron download failed, HTTP ' + r.status);
    content = Buffer.from(await r.arrayBuffer());
  }
  if (sha(content) !== checksums[file]) throw new Error('SHA-256 mismatch for ' + file);
  if (!fs.existsSync(location)) fs.writeFileSync(location, content);
  return readZip(content);
}

function windowsExe(entry, ico) {
  const { NtExecutable, NtExecutableResource, Data, Resource } = require('resedit');
  const exe = NtExecutable.from(unpack(entry));
  const resources = NtExecutableResource.from(exe);
  const icons = Data.IconFile.from(ico).icons.map(item => item.data);
  const group = Resource.IconGroupEntry.fromEntries(resources.entries)[0];
  Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, icons);
  const version = Resource.VersionInfo.fromEntries(resources.entries)[0];
  const nums = project.version.split('.').map(Number);
  version.setFileVersion(...nums, 0, 1033);
  version.setProductVersion(...nums, 0, 1033);
  version.setStringValues({ lang: 1033, codepage: 1200 }, {
    FileDescription: 'Moonshot', ProductName: 'Moonshot', CompanyName: 'Moonshot',
    InternalName: 'Moonshot.exe', OriginalFilename: 'Moonshot.exe'
  });
  version.outputToResourceEntries(resources.entries);
  resources.outputResource(exe);
  return pack(Buffer.from(exe.generate()), 0o100755);
}

function macPlist(entry) {
  let content = unpack(entry).toString('utf8')
    .replaceAll('com.github.Electron', 'app.moonshot.compare')
    .replaceAll('<string>Electron', '<string>Moonshot')
    .replaceAll('public.app-category.developer-tools', 'public.app-category.sports')
    .replace(/<key>ElectronAsarIntegrity<\/key>\s*<dict>\s*<key>Resources\/default_app.asar<\/key>\s*<dict>[\s\S]*?<\/dict>\s*<\/dict>/, '');
  for (const key of ['CFBundleShortVersionString', 'CFBundleVersion']) {
    const re = new RegExp('(<key>' + key + '</key>\\s*<string>)[^<]+');
    content = content.replace(re, (_, head) => head + project.version);
  }
  return pack(content);
}

function assemble(source, mac, iconPng, html) {
  const output = new Map();
  const icons = makeIcons(iconPng);
  const base = mac ? 'Moonshot.app/Contents/Resources/' : 'Moonshot/resources/';
  for (const [original, entry] of source) {
    if (original.endsWith('/default_app.asar')) continue;
    let name, value = entry;
    if (mac) {
      name = original.replace(/^Electron\.app\//, 'Moonshot.app/')
        .replace(/\/MacOS\/Electron$/, '/MacOS/Moonshot')
        .replaceAll('Electron Helper', 'Moonshot Helper');
      if (name.endsWith('.app/Contents/Info.plist')) value = macPlist(entry);
      if (name === base + 'electron.icns') value = pack(icons.icns);
    } else {
      name = 'Moonshot/' + original.replace(/^electron(?=\.exe$|_wer\.dll$)/, 'Moonshot');
      if (original === 'electron.exe') value = windowsExe(entry, icons.ico);
    }
    output.set(name, value);
  }
  const app = base + 'app/';
  const { name, productName, version, main, description } = project;
  output.set(app + 'package.json', pack(JSON.stringify({name, productName, version, main, description})));
  for (const filename of ['main.cjs', 'preload.cjs', 'archive.cjs', 'brief.cjs', 'odds-bridge.cjs', 'provider-key.cjs']) {
    output.set(app + 'desktop/' + filename, pack(read('desktop/' + filename)));
  }
  output.set(app + 'desktop/icon.png', pack(iconPng));
  output.set(app + 'dist/Moonshot.html', pack(html));
  const executable = mac ? 'Moonshot.app/Contents/MacOS/Moonshot' : 'Moonshot/Moonshot.exe';
  if (!output.has(executable)) throw new Error('Unexpected runtime layout');
  return output;
}

function signOnMac(archive) {
  // Development ad-hoc signature only. Public distribution still requires
  // a Developer ID and Apple notarization to avoid Gatekeeper warnings.
  const temp = fs.mkdtempSync(path.join(cache, 'codesign-'));
  const bundle = path.join(temp, 'Moonshot.app');
  const run = (program, args) => execFileSync(program, args, { cwd: temp, stdio: 'inherit' });
  try {
    run('/usr/bin/ditto', ['-x', '-k', archive, temp]);
    run('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', '--timestamp=none', bundle]);
    run('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle]);
    const signed = path.join(cache, path.basename(temp) + '.zip');
    run('/usr/bin/ditto', ['-c', '-k', '--norsrc', temp, signed]);
    fs.renameSync(signed, archive);
  } finally {
    fs.rmSync(temp, { force: true, recursive: true });
  }
}

function smokeTest(archive, mac) {
  const temp = fs.mkdtempSync(path.join(cache, 'launch-'));
  const executable = path.join(temp, mac ? 'Moonshot.app/Contents/MacOS/Moonshot' : 'Moonshot/Moonshot.exe');
  const options = { cwd: temp, stdio: 'inherit', windowsHide: true, timeout: 60000 };
  try {
    if (mac) execFileSync('/usr/bin/ditto', ['-x', '-k', archive, temp], options);
    else execFileSync('tar.exe', ['-xf', archive, '-C', temp], options);
    execFileSync(executable, ['--moonshot-smoke', '--user-data-dir=' + path.join(temp, 'profile')], options);
    console.log('Verified desktop startup, sandbox, odds bridge and empty board.');
  } finally {
    fs.rmSync(temp, { force: true, recursive: true, maxRetries: 5 });
  }
}

async function build(target) {
  if (!Object.hasOwn(targets, target)) throw new Error('Choose ' + Object.keys(targets).join(', '));
  const html = read('dist/Moonshot.html');
  if (!html.includes('MoonOdds') || !html.includes('MoonEngine') || !html.includes('id="optimizer"')) {
    throw new Error('Missing application in dist/Moonshot.html, run npm run build.');
  }
  const png = read('desktop/icon.png');
  const mac = target.startsWith('darwin');
  const source = await electronZip(target);
  const output = assemble(source, mac, png, html);
  const file = 'Moonshot-' + targets[target] + '.zip';
  const archive = path.join(releases, file);
  fs.mkdirSync(releases, { recursive: true });
  fs.writeFileSync(archive, writeZip(output));
  if (mac && process.platform === 'darwin') signOnMac(archive);
  if (process.env.GITHUB_ACTIONS === 'true' && target === process.platform + '-' + process.arch) {
    smokeTest(archive, mac);
  }
  console.log(sha(fs.readFileSync(archive)) + '  ' + file);
}

if (require.main === module) build(process.argv[2]).catch(err => {
  console.error(err.message);
  process.exitCode = 1;
});
