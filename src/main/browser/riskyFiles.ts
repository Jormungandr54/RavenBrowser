/**
 * File types that run code, or can ask to, when opened: programs, installers,
 * scripts, shortcuts, disk images, packages and Office files with macros.
 * Raven asks before opening one from the Downloads panel.
 */
const RISKY_EXTENSIONS = new Set([
  // Windows programs, installers and libraries
  'exe', 'msi', 'msp', 'com', 'scr', 'pif', 'dll', 'cpl', 'sys', 'appx', 'msix', 'appinstaller', 'application', 'gadget',
  // scripts and automation
  'bat', 'cmd', 'ps1', 'psm1', 'psd1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'hta', 'reg', 'msc', 'scf', 'sct',
  'sh', 'bash', 'zsh', 'command', 'py', 'pyw', 'pl', 'rb', 'jar', 'jnlp',
  // shortcuts and links that start programs
  'lnk', 'url', 'inf', 'ink', 'library-ms', 'search-ms', 'website',
  // disk images and packages
  'iso', 'img', 'vhd', 'vhdx', 'dmg', 'pkg', 'mpkg', 'app', 'deb', 'rpm', 'appimage', 'run', 'apk',
  // help files and Office documents with macros
  'chm', 'hlp', 'docm', 'dotm', 'xlsm', 'xltm', 'xlam', 'pptm', 'potm', 'ppam', 'sldm', 'xll', 'wll'
])

/** True when the file name ends in a type that can run code. Only the last extension counts ("a.pdf.exe" is an .exe). */
export function isRiskyFile(filename: string): boolean {
  // Windows ignores trailing dots and spaces ("setup.exe. " is still setup.exe).
  const name = (filename.split(/[\\/]/).pop() ?? '').replace(/[. ]+$/, '').toLowerCase()
  const dot = name.lastIndexOf('.')
  return dot >= 0 && RISKY_EXTENSIONS.has(name.slice(dot + 1))
}
