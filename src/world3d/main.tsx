import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import World3D from './World3D'
import '../index.css'
import './world3d.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <World3D />
  </StrictMode>,
)
