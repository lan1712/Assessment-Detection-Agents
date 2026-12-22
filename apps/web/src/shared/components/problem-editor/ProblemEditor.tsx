import { useRef, useState } from 'react'
import { CKEditor } from '@ckeditor/ckeditor5-react'
import {
  ClassicEditor, Essentials, Paragraph, Heading, Bold, Italic, Underline, Superscript, Subscript,
  List, Table, TableToolbar, Code, CodeBlock, type EditorConfig,
} from 'ckeditor5'
import 'ckeditor5/ckeditor5.css'
import './editor.css'
import { outline } from './statement.ts'

const config: EditorConfig = {
  licenseKey: 'GPL',
  label: 'Problem statement',
  placeholder: 'Describe the task, input, output and constraints…',
  plugins: [Essentials, Paragraph, Heading, Bold, Italic, Underline, Superscript, Subscript, List,
    Table, TableToolbar, Code, CodeBlock],
  toolbar: ['undo', 'redo', '|', 'heading', '|', 'bold', 'italic', 'underline', 'superscript',
    'subscript', '|', 'bulletedList', 'numberedList', '|', 'insertTable', 'code', 'codeBlock'],
  table: { contentToolbar: ['tableColumn', 'tableRow', 'mergeTableCells'] },
  codeBlock: { languages: [
    { language: 'plaintext', label: 'Plain text' },
    { language: 'cpp', label: 'C++' },
    { language: 'python', label: 'Python' },
  ] },
}

export default function ProblemEditor({ value, onChange }: { value: string; onChange: (html: string) => void }) {
  const editor = useRef<ClassicEditor | null>(null)
  const [status, setStatus] = useState<'starting' | 'ready' | 'error'>('starting')
  function insertOutline() {
    const instance = editor.current
    const root = instance?.model.document.getRoot()
    if (!instance || !root) return
    const fragment = instance.data.toModel(instance.data.processor.toView(outline))
    instance.model.change(writer => {
      writer.setSelection(root, 'end')
      instance.model.insertContent(fragment)
    })
    instance.editing.view.focus()
  }
  return <div className="problem-editor">
    <CKEditor editor={ClassicEditor} data={value} config={config}
      onReady={instance => { editor.current = instance; setStatus('ready') }}
      onChange={(_, instance) => onChange(instance.getData())}
      onError={() => setStatus('error')} />
    {status === 'error' && <p className="field-error" role="alert">Editor unavailable. Save the draft and reload this page.</p>}
    <button className="text-link" type="button" disabled={status !== 'ready'} onClick={insertOutline}>
      + Insert problem template
    </button>
  </div>
}
