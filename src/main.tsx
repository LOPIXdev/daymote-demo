import { createRoot } from 'react-dom/client'
import { App } from './App'
import './style.css'

// The public demo ships no service worker and keeps nothing in Cache Storage. If an earlier build on this origin
// registered one, remove it, so no shell cache can ever hold session content.
if ('serviceWorker' in navigator) void navigator.serviceWorker.getRegistrations().then(all => all.forEach(registration => void registration.unregister())).catch(() => undefined)
if ('caches' in globalThis) void caches.keys().then(keys => keys.filter(key => key.startsWith('daymote-')).forEach(key => void caches.delete(key))).catch(() => undefined)

createRoot(document.getElementById('root')!).render(<App />)
