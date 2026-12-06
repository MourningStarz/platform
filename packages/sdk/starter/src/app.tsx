import { useState } from 'react'

import type { CSSStyleSheet } from '@homestuck/sdk/types'
import { Button, StyleSheet } from '@homestuck/sdk/ui'

/**
 * Theme overrides. `StyleSheet` writes these as a `<style>` element in the `theme` layer, after
 * dropping anything unsafe, so the values can come from user or CMS data.
 */
const theme: CSSStyleSheet = {
  ':root': { '--radius': '0.5rem' },
}

export function App() {
  const [dark, setDark] = useState(false)

  const toggleDark = () => {
    // The SDK themes switch on a `dark` class on <html>.
    document.documentElement.classList.toggle('dark', !dark)
    setDark(!dark)
  }

  return (
    <main>
      <StyleSheet data={theme} layer="theme" />
      <h1>Hello from @homestuck/sdk</h1>
      <p>Edit src/app.tsx to get started.</p>
      <Button onClick={toggleDark}>{dark ? 'Light mode' : 'Dark mode'}</Button>
    </main>
  )
}
