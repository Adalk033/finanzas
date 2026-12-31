import { app, Menu, type MenuItemConstructorOptions } from 'electron'
import { t, type MessageKey } from '../src/i18n/catalog.js'

type MenuRole = NonNullable<MenuItemConstructorOptions['role']>

function command(role: MenuRole, key: MessageKey): MenuItemConstructorOptions {
  return { role, label: t(key) }
}

export function updateApplicationMenu(): void {
  const separator = { type: 'separator' } as const
  const isMac = process.platform === 'darwin'
  const appName = app.getName()
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    isMac ? {
      label: appName,
      submenu: [
        { role: 'about', label: t('menu.about', { appName }) },
        separator,
        { role: 'services', label: t('menu.services') },
        separator,
        { role: 'hide', label: t('menu.hide', { appName }) },
        command('hideOthers', 'menu.hideOthers'),
        command('unhide', 'menu.showAll'),
        separator,
        { role: 'quit', label: t('menu.quitApp', { appName }) },
      ],
    } : {
      label: t('common.file'),
      submenu: [command('quit', 'menu.exit')],
    },
    {
      label: t('common.edit'),
      submenu: [
        command('undo', 'menu.undo'),
        command('redo', 'menu.redo'),
        separator,
        command('cut', 'menu.cut'),
        command('copy', 'menu.copy'),
        command('paste', 'menu.paste'),
        ...(isMac ? [command('pasteAndMatchStyle', 'menu.pasteAndMatchStyle')] : []),
        command('delete', 'common.delete'),
        command('selectAll', 'menu.selectAll'),
      ],
    },
    {
      label: t('menu.view'),
      submenu: [
        command('reload', 'common.reload'),
        command('forceReload', 'menu.forceReload'),
        command('toggleDevTools', 'menu.developerTools'),
        separator,
        command('resetZoom', 'menu.actualSize'),
        command('zoomIn', 'menu.zoomIn'),
        command('zoomOut', 'menu.zoomOut'),
        separator,
        command('togglefullscreen', 'menu.fullScreen'),
      ],
    },
    {
      label: t('menu.window'),
      ...(isMac ? { role: 'windowMenu' as const } : {}),
      submenu: [
        command('minimize', 'menu.minimize'),
        command('zoom', 'menu.zoom'),
        separator,
        command('close', 'menu.close'),
        ...(isMac ? [command('front', 'menu.bringAllToFront')] : []),
      ],
    },
  ]))
}
