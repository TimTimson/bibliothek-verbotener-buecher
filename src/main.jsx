import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './shelf.css'
import './raster.css'
import Story from './Story.jsx'
import Zuordnen from './Zuordnen.jsx'

// Eine Seite (Scrollytelling + Erkundung). #zuordnen = Arbeitsansicht für die händische Themen-Zuordnung.
const current = () => (location.hash.slice(1) === 'zuordnen' ? 'zuordnen' : 'story')

function Root() {
  const [view, setView] = useState(current)
  useEffect(() => {
    const on = () => { setView(current()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  if (view === 'zuordnen') {
    return (
      <>
        <nav className="topnav"><a href="#">← Verbannte Bücher</a><span className="brand">Themen zuordnen</span></nav>
        <Zuordnen />
      </>
    )
  }
  return <Story />
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
