import { defaultTreeAdapter as tree, parseFragment, serialize } from 'parse5'
import { check, text } from './core.mjs'

const htmlNamespace = 'http://www.w3.org/1999/xhtml'
const formattingTags = new Set([
  'p', 'br', 'h2', 'h3', 'h4', 'strong', 'i', 'em', 'b', 'u', 'sup', 'sub',
  'ol', 'ul', 'li', 'figure', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'pre', 'code',
])
const discardedTags = new Set([
  'script', 'style', 'template', 'iframe', 'object', 'embed', 'noscript', 'xmp',
  'textarea', 'title', 'noembed', 'noframes', 'plaintext',
])

function allowedAttributes(tag, attrs) {
  return attrs.filter(({ name, value, namespace }) => {
    if (namespace) return false
    if (name === 'class')
      return (tag === 'figure' && value === 'table') ||
        (tag === 'code' && /^language-(cpp|python|plaintext)$/.test(value))
    if (name === 'start') return tag === 'ol' && /^-?\d{1,6}$/.test(value)
    return ['td', 'th'].includes(tag) && ['colspan', 'rowspan'].includes(name) &&
      /^[1-9]\d{0,2}$/.test(value)
  })
}

export function cleanStatementHtml(value) {
  const input = parseFragment(text(value, 20000))
  const output = tree.createDocumentFragment()
  let hasVisibleText = false
  function copyChildren(source, parent, depth) {
    check(depth <= 64, 'INVALID_STATEMENT', 422)
    for (const node of source.childNodes ?? []) {
      if (tree.isTextNode(node)) {
        const value = tree.getTextNodeContent(node)
        if (value.replace(/[\s\u200B-\u200D\uFEFF]/g, '')) hasVisibleText = true
        tree.insertText(parent, value)
      } else if (tree.isElementNode(node) && node.namespaceURI === htmlNamespace &&
        !discardedTags.has(node.tagName)) {
        let target = parent
        if (formattingTags.has(node.tagName)) {
          target = tree.createElement(node.tagName, htmlNamespace, allowedAttributes(node.tagName, node.attrs))
          tree.appendChild(parent, target)
        }
        copyChildren(node, target, depth + 1)
      }
    }
  }
  copyChildren(input, output, 0)
  const html = serialize(output)
  check(hasVisibleText && html.length <= 20000, 'INVALID_STATEMENT', 422)
  return html
}
