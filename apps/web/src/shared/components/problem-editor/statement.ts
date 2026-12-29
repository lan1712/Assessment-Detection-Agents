import DOMPurify from 'dompurify'

import type { Format } from '../../api/v2/types.ts'
export type { Format }

export const vietnameseOutline = [
  '<h2>Mô tả</h2><p>Mô tả yêu cầu của bài tập.</p>',
  '<h2>Đầu vào</h2><p>Nêu định dạng dữ liệu đầu vào.</p>',
  '<h2>Đầu ra</h2><p>Nêu kết quả mong đợi.</p>',
  '<h2>Giới hạn</h2><ul><li>Liệt kê các giới hạn.</li></ul>',
  '<h2>Ví dụ</h2><figure class="table"><table><thead><tr><th>Đầu vào</th><th>Đầu ra</th></tr></thead>',
  '<tbody><tr><td>2 3</td><td>5</td></tr></tbody></table></figure>',
].join('')

export const outline = [
  '<h2>Description</h2><p>Describe the task here.</p>',
  '<h2>Input</h2><p>Specify the input format.</p>',
  '<h2>Output</h2><p>Specify the expected output.</p>',
  '<h2>Constraints</h2><ul><li>List the limits here.</li></ul>',
  '<h2>Examples</h2><figure class="table"><table><thead><tr><th>Input</th><th>Output</th></tr></thead>',
  '<tbody><tr><td>2 3</td><td>5</td></tr></tbody></table></figure>',
].join('')

// Output is deliberately narrower than arbitrary HTML. No links, images, styles or embedded content.
function clean(html: string) {
  const fragment = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['p', 'br', 'h2', 'h3', 'h4', 'strong', 'i', 'em', 'b', 'u', 'sup', 'sub',
      'ol', 'ul', 'li', 'figure', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'pre', 'code'],
    ALLOWED_ATTR: ['class', 'colspan', 'rowspan', 'start'],
    ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, RETURN_DOM_FRAGMENT: true,
  })
  if (!fragment) return document.createDocumentFragment()
  for (const element of fragment.querySelectorAll('[class]')) {
    if (!element.matches('figure.table, code.language-cpp, code.language-python, code.language-plaintext') ||
        element.classList.length !== 1) element.removeAttribute('class')
  }
  return fragment
}

export function statementHtml(value: string, format?: Format) {
  const container = document.createElement('div')
  if (format !== 'HTML') {
    container.textContent = value
    return value ? '<p>' + container.innerHTML.replace(/\r\n?|\n/g, '<br>') + '</p>' : ''
  }
  container.append(clean(value))
  return container.innerHTML
}

export function statementText(html: string) {
  return (clean(html).textContent ?? '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim()
}

// Keep code indentation and table boundaries in the TEXT revision.
export function plainStatement(html: string) {
  const fragment = clean(html)
  for (const br of fragment.querySelectorAll('br')) br.replaceWith('\n')
  for (const index of fragment.querySelectorAll('sup, sub')) {
    index.before(index.matches('sup') ? '^{' : '_{')
    index.after('}')
  }
  for (const cell of fragment.querySelectorAll('th, td')) {
    if (cell.nextElementSibling) cell.after('\t')
  }
  for (const block of fragment.querySelectorAll('h2,h3,h4,p,li,tr,pre')) {
    if (block.closest('th,td') && !block.nextElementSibling) continue
    if (!block.textContent?.endsWith('\n')) block.append('\n')
  }
  return (fragment.textContent ?? '').replace(/\n$/, '')
}
