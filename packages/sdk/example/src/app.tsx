import { useState } from 'react'

import type { CSSStyleSheet } from '@homestuck/sdk/types'
import { Button, Spinner, StyleSheet, useDebounce } from '@homestuck/sdk/ui'
import { toKebabCase } from '@homestuck/sdk/utils'

const theme: CSSStyleSheet = {
  ':root': { '--background': 'var(--color-john)', '--foreground': '#ffffff' },
}

export function App() {
  const [clicks, setClicks] = useState(0)
  const debounced = useDebounce(clicks)

  return (
    <main className={toKebabCase('exampleApp')}>
      <StyleSheet
        data={theme}
        layer="theme"
        onReject={(rejection) => {
          // oxlint-disable-next-line no-console -- the example shows how to log dropped rules
          console.warn(rejection)
        }}
      />
      <Button onClick={() => setClicks((count) => count + 1)}>Clicked {debounced} times</Button>
      <Spinner />
    </main>
  )
}
