import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import World from './World'
import '../index.css'
import './world.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <World />
  </StrictMode>,
)
