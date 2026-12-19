// 使い捨て検証: ウィンドウなしでクリップボード変化を取得できるか (Electron 45 の非同期 clipboard API)
const { app, clipboard } = require('electron')
if (process.env.SPIKE_X11_IN_CODE === '1') app.commandLine.appendSwitch('ozone-platform', 'x11')
let last = null
let n = 0
async function poll() {
  try {
    const items = await clipboard.read()
    const types = items.flatMap((i) => i.types).join(',')
    let t = ''
    try { t = await clipboard.readText() } catch (e) { t = 'ERR ' + e.message }
    const cur = types + '|' + t
    if (cur !== last) { last = cur; console.log('SPIKE CHANGE types=[' + types + '] text=' + JSON.stringify(t.slice(0, 60))) }
  } catch (e) { console.log('SPIKE ERR', e.message) }
  if (n++ % 10 === 0) console.log('SPIKE tick', n)
}
app.whenReady().then(() => {
  console.log('SPIKE ready ozone-in-code=', process.env.SPIKE_X11_IN_CODE === '1', 'windows=', require('electron').BrowserWindow.getAllWindows().length)
  setInterval(poll, 400)
})
app.on('window-all-closed', () => {})
