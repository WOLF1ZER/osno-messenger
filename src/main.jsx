
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// fonts are bundled with the app (no Google Fonts requests that reveal users' IPs)
import '@fontsource/barlow/300.css'
import '@fontsource/barlow/400.css'
import '@fontsource/barlow/500.css'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow/700.css'
import '@fontsource/barlow-condensed/500.css'
import '@fontsource/barlow-condensed/600.css'
import '@fontsource/barlow-condensed/700.css'
import './index.css'
import App from './App.jsx'
import { initPWA } from './lib/pwa.js'
import { initViewport } from './lib/viewport.js'
import { unlockAudio } from './lib/sounds.js'
import { applyTheme } from './lib/theme.js'

initPWA()
initViewport()
applyTheme()
// browsers only allow sound after a tap: unlock it on the first one
window.addEventListener('pointerdown', unlockAudio, { once: true, capture: true })

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
