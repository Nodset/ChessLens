const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { spawn } = require('node:child_process')
const { Readable, Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')

const repo = 'Nodset/NinthFile'
const releases = 'https://github.com/' + repo + '/releases'
const manifest = 'installer.sigstore.json'
const stable = /^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/
function installer(version) {
  if (!stable.test(version)) throw Error('Invalid version')
  return 'NinthFile-Setup-' + version + '-x64.exe'
}

function candidate(release, current) {
  if (release.draft || release.prerelease || !release.tag_name?.startsWith('v'))
    return null
  const version = release.tag_name.slice(1)
  if (!stable.test(version) || !stable.test(current)) return null
  const parts = current.split('.').map(Number)
  const diff = version
    .split('.')
    .map((n, i) => Number(n) - parts[i])
    .find((n) => n !== 0)
  if (!diff || diff < 0) return null
  const asset = release.assets.find((a) => a.name === installer(version))
  if (!asset || !release.assets.some((a) => a.name === manifest))
    throw Error('Missing update files')
  return { version, size: asset.size }
}

// Only a signed statement from the release workflow can authorize an installer.
// Never use a URL, checksum or command supplied by release metadata as authority.
function signedHash(json, version) {
  const { bundleFromJSON } = require('@sigstore/bundle')
  const { TrustedRoot } = require('@sigstore/protobuf-specs')
  const {
    Verifier,
    toTrustMaterial,
    toSignedEntity,
  } = require('@sigstore/verify')
  const root = TrustedRoot.fromJSON(require('./trusted_root.json'))
  const bundle = bundleFromJSON(json)
  const entity = toSignedEntity(bundle)
  const envelope = bundle.content.dsseEnvelope
  if (
    !envelope ||
    envelope.payloadType !== 'application/vnd.in-toto+json' ||
    entity.key.$case !== 'certificate'
  )
    throw Error('Expected a signed build statement')
  new Verifier(toTrustMaterial(root)).verify(entity, {
    subjectAlternativeName:
      /^https:\/\/github\.com\/Nodset\/NinthFile\/\.github\/workflows\/windows-release\.yml@refs\/heads\/main$/,
    extensions: { issuer: 'https://token.actions.githubusercontent.com' },
  })
  const statement = JSON.parse(Buffer.from(envelope.payload).toString())
  const subject = statement.subject?.find((s) => s.name === installer(version))
  if (
    statement._type !== 'https://in-toto.io/Statement/v1' ||
    statement.predicateType !== 'https://slsa.dev/provenance/v1' ||
    !/^[a-f0-9]{64}$/.test(subject?.digest?.sha256)
  )
    throw Error('Installer identity mismatch')
  return subject.digest.sha256
}

async function request(url, timeout = 15000) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeout),
    headers: { 'User-Agent': 'NinthFile-updater' },
  })
  if (!response.ok || !response.url.startsWith('https://'))
    throw Error('Download failed')
  return response
}

async function saveVerified(response, file, expected, size, progress) {
  if (!Number.isSafeInteger(size) || size <= 0 || size > 512 * 1024 * 1024)
    throw Error('Unexpected installer size')
  const hash = createHash('sha256')
  let bytes = 0,
    percent = 0
  const meter = new Transform({
    transform(chunk, encoding, done) {
      bytes += chunk.length
      if (bytes > size) return done(Error('Oversized download'))
      hash.update(chunk)
      const next = Math.floor((100 * bytes) / size)
      if (next !== percent) progress((percent = next))
      done(null, chunk)
    },
  })
  await pipeline(
    Readable.fromWeb(response.body),
    meter,
    fs.createWriteStream(file, { flags: 'wx' }),
  )
  if (bytes !== size || hash.digest('hex') !== expected)
    throw Error('Installer verification failed')
}

function registerUpdates({ app, ipcMain, shell, win }) {
  const installed = process.platform === 'win32' && app.isPackaged
  let offer = null,
    busy = false
  const cache = path.join(app.getPath('userData'), 'updates')
  const setup = path.join(cache, 'setup.exe')
  if (installed) {
    try {
      fs.rmSync(setup, { force: true })
    } catch {}
  }
  ipcMain.handle('update-info', () => ({
    installed,
    version: app.getVersion(),
  }))
  ipcMain.handle('check-update', async () => {
    if (busy) return { busy: true }
    busy = true
    try {
      const response = await request(
        'https://api.github.com/repos/' + repo + '/releases/latest',
      )
      offer = candidate(await response.json(), app.getVersion())
      return { version: offer?.version }
    } catch {
      return { error: 'Could not check for updates. Try again later.' }
    } finally {
      busy = false
    }
  })
  ipcMain.on('release-notes', () =>
    shell.openExternal(releases + (offer ? '/tag/v' + offer.version : '')),
  )
  ipcMain.handle('install-update', async (event, version) => {
    if (
      !installed ||
      !offer ||
      version !== offer.version ||
      busy ||
      event.sender !== win.webContents
    )
      return 'Check for updates again.'
    busy = true
    try {
      const base = releases + '/download/v' + version + '/'
      const proof = await request(base + manifest)
      const expected = signedHash(await proof.json(), version)
      fs.mkdirSync(cache, { recursive: true })
      fs.rmSync(setup, { force: true })
      const data = await request(base + installer(version), 600000)
      await saveVerified(data, setup, expected, offer.size, (p) => {
        if (!win.isDestroyed()) win.webContents.send('download-progress', p)
      })
      if (win.isDestroyed()) throw Error('Closed')
      const child = spawn(setup, ['/S', '/NinthFileUpdatePID=' + process.pid], {
        detached: true,
        stdio: 'ignore',
        cwd: cache,
      })
      await new Promise((resolve, reject) => {
        child.once('error', reject)
        child.once('spawn', resolve)
      })
      child.unref()
      app.quit()
      return null
    } catch (error) {
      console.warn('Update stopped:', error.message)
      try {
        fs.rmSync(setup, { force: true })
      } catch {}
      busy = false
      return 'Update stopped. Check your connection and try again, or use the release page.'
    }
  })
}
module.exports = {
  registerUpdates,
  candidate,
  signedHash,
  saveVerified,
  installer,
}
