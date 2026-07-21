const { _electron: electron } = require('playwright-core')
const outDir = 'C:\\Users\\Vishal\\AppData\\Local\\Temp\\claude\\C--Users-Vishal-Desktop-claude\\a159a0df-4e0e-438f-ba0f-8aa6f9dd8aa2\\scratchpad\\'
async function main() {
  const app = await electron.launch({ args: ['.'], timeout: 30000 })
  const win = await app.firstWindow({ timeout: 30000 })
  await win.waitForLoadState('domcontentloaded', { timeout: 30000 })
  await win.waitForTimeout(6000) // let the (now-broken) fetch attempt fail
  await win.screenshot({ path: outDir + '05-forced-stale.png' })
  const text = await win.textContent('body')
  console.log('Global STALE shown:', text.includes('STALE'))
  await app.close().catch(() => {})
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
