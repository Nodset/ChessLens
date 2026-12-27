import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { Data, Resource, NtExecutable, NtExecutableResource } from 'resedit'

const json = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const { version, devDependencies } = json('package.json')
const electron = devDependencies.electron
const archive = 'electron-v' + electron + '-win32-x64.zip'
const digest = path => createHash('sha256').update(fs.readFileSync(path)).digest('hex')
const zip = 'dist/' + archive
const stage = 'dist/runtime'
const app = stage + '/resources/app'
fs.mkdirSync('dist', { recursive: true })
if (!fs.existsSync(zip)) {
  execFileSync('curl', ['-fL', '--retry', '3', '-o', zip,
    'https://github.com/electron/electron/releases/download/v' + electron + '/' + archive], {stdio:'inherit'})
}
if (digest(zip) !== json('node_modules/electron/checksums.json')[archive]) {
  throw Error('Electron checksum mismatch. Remove ' + zip + ' and retry.')
}
fs.rmSync(stage, { recursive: true, force: true })
execFileSync('unzip', ['-q', zip, '-d', stage])
fs.unlinkSync(stage + '/resources/default_app.asar')
fs.mkdirSync(app)
for (const file of ['assets','index.html','style.css','pieces.js','broadcast.js','viewer.js','live.js',
  'package.json','preload.cjs','main.cjs','core.cjs','tracker.cjs','diagnostics.cjs','windows.cjs','preferences.js','updater.cjs','trusted_root.json','node_modules/@sigstore',
  'node_modules/chess.js/package.json','node_modules/chess.js/LICENSE','node_modules/chess.js/dist/cjs/chess.js']) {
  fs.cpSync(file, app + '/' + file, {recursive:true})
}
fs.renameSync(stage+'/LICENSE',stage+'/LICENSE.electron.txt')
for(const file of ['LICENSE','THIRD_PARTY_NOTICES.md']) fs.copyFileSync(file,stage+'/'+file)

// Use the app identity for Explorer, shortcuts and the taskbar.
function brand() {
  const exe = NtExecutable.from(fs.readFileSync(stage+'/electron.exe'), {ignoreCert:true})
  const resources = NtExecutableResource.from(exe)
  const icons = Data.IconFile.from(fs.readFileSync('assets/ninthfile.ico'))
  const group = Resource.IconGroupEntry.fromEntries(resources.entries)[0]
  Resource.IconGroupEntry.replaceIconsForResource(resources.entries,group.id,group.lang,icons.icons.map(i=>i.data))
  const [info] = Resource.VersionInfo.fromEntries(resources.entries)
  const parts = version.split('.').map(Number)
  info.setFileVersion(...parts,0,1033)
  info.setProductVersion(...parts,0,1033)
  info.setStringValues({lang:1033,codepage:1200},{
    CompanyName:'Liseth Solutions', FileDescription:'NinthFile', ProductName:'NinthFile',
    InternalName:'NinthFile', OriginalFilename:'NinthFile.exe'
  })
  info.outputToResourceEntries(resources.entries)
  resources.outputResource(exe)
  fs.writeFileSync(stage+'/NinthFile.exe',Buffer.from(exe.generate()))
  fs.unlinkSync(stage+'/electron.exe')
}
brand()

// Delete only installed files, leaving any user files and engine settings intact.
const cleanup = []
function inventory(dir) {
  for(const entry of fs.readdirSync(stage+dir,{withFileTypes:true})) {
    const path=dir+'/'+entry.name
    const target='"$INSTDIR'+path.replaceAll('/','\\')+'"'
    if(entry.isDirectory()) {
      inventory(path)
      cleanup.push('RMDir '+target)
    } else cleanup.push('Delete '+target)
  }
}
inventory('')
fs.writeFileSync('dist/remove.nsh',cleanup.join('\n')+'\n')
execFileSync('makensis',['-V2','-DVERSION='+version,'packaging/setup.nsi'],{stdio:'inherit'})
const name='NinthFile-Setup-'+version+'-x64.exe'
fs.writeFileSync('dist/SHA256SUMS.txt',digest('dist/'+name)+'  '+name+'\n')
