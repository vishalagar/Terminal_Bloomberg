import { app, BrowserWindow } from 'electron'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import { createMainWindow, getMainWindow } from './window'
import { createTray } from './tray'
import { registerIpc } from './ipc'
import { start as startScheduler } from './services/scheduler'
import { startCallsLoop } from './services/callsService'
import { startTelegramBot, stopTelegramBot } from './services/telegramService'

/**
 * Phase A entrypoint: wires window + tray + auto-launch together.
 * Phase B adds the data layer: IPC handlers/push events (`ipc.ts`) and the
 * quotes/news polling scheduler (`services/scheduler.ts`). The Calls engine
 * (`services/callsService.ts`) runs its own market-hours-aware poll loop for
 * advisory F&O trade signals.
 */

// Launched via `setLoginItemSettings({ args: ['--hidden'] })` — start
// tray-only, skip showing the window.
const startHidden = process.argv.includes('--hidden')

// Single-instance lock: a second launch (e.g. double-clicking the icon
// again) should just focus the existing window instead of starting a
// second app.
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const win = getMainWindow()
    if (win) {
      win.show()
      win.focus()
    }
  })

  app.whenReady().then(() => {
    // Sets app user model id for Windows notifications/taskbar grouping.
    electronApp.setAppUserModelId('com.vishal.terminal')

    // Default open/close devtools shortcuts, watch window shortcuts in dev.
    app.on('browser-window-created', (_, window) => {
      optimizer.watchWindowShortcuts(window)
    })

    const window = createMainWindow()
    if (!startHidden) {
      window.once('ready-to-show', () => window.show())
    }

    createTray()
    registerIpc()
    startScheduler()
    startCallsLoop()
    startTelegramBot() // no-ops until enabled + a bot token exist in settings

    app.on('activate', () => {
      // macOS convention: re-show/re-create the window when the dock
      // icon is clicked and no windows are open.
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow().show()
      } else {
        getMainWindow()?.show()
      }
    })
  })

  // This is a tray app: closing the window hides it (see window.ts),
  // and quitting only happens via the tray's "Quit" item. Don't quit
  // when all windows are closed on any platform.
  app.on('window-all-closed', () => {
    // Intentionally not calling app.quit() here.
  })

  // Abort the Telegram long-poll rather than leaving it to time out on its own.
  app.on('before-quit', () => {
    stopTelegramBot()
  })
}
