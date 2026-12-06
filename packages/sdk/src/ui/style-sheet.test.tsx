import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vite-plus/test'

import { StyleSheet } from './style-sheet'

describe('StyleSheet', () => {
  it('renders safe rules in a style element', () => {
    const html = renderToStaticMarkup(
      <StyleSheet data={{ ':root': { '--a': '#fff' } }} layer="theme" />,
    )
    expect(html).toBe('<style type="text/css">@layer theme {\n:root {\n  --a: #fff;\n}\n}</style>')
  })
  it.each([
    ['closing the element', '</style><script>alert(1)</script>'],
    ['breaking out of the declaration', 'red;} body { display: none'],
    ['loading a resource', 'url(https://evil.test/x.png)'],
  ])('drops a value %s and reports it', (_, value) => {
    const onReject = vi.fn()
    const html = renderToStaticMarkup(
      <StyleSheet data={{ ':root': { '--a': value, '--b': '1' } }} onReject={onReject} />,
    )
    expect(html).toBe('<style type="text/css">:root {\n  --b: 1;\n}</style>')
    expect(html).not.toContain('evil')
    expect(onReject).toHaveBeenCalledOnce()
  })
  it('renders nothing when every rule is dropped', () => {
    expect(renderToStaticMarkup(<StyleSheet data={{ ':root': { '--a': '</style>' } }} />)).toBe('')
  })
  it('ignores children and dangerouslySetInnerHTML passed by callers', () => {
    const props = { dangerouslySetInnerHTML: { __html: '</style>' } } as object
    const html = renderToStaticMarkup(<StyleSheet data={{ ':root': { '--a': '1' } }} {...props} />)
    expect(html).toBe('<style type="text/css">:root {\n  --a: 1;\n}</style>')
  })
})
