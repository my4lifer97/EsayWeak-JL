import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './app.css'
import '../index.css'
import App from './App'

// The phone app's entry (`npm run build:app`); vite.config.ts puts it in place of src/main.tsx.
// Dark is the app's own look, so a first start is dark whatever the phone uses; the switch in
// Profile / Settings is remembered from then on.
if (!localStorage.getItem('theme')) localStorage.setItem('theme', 'dark')
// The website starts customers in Hebrew and owners in English. The app is one place, so both
// start in the customer's.
if (!localStorage.getItem('lang')) localStorage.setItem('lang', localStorage.getItem('customerLang') ?? 'HE')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
