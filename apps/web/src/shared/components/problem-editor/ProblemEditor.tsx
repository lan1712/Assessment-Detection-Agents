import { useLanguage } from '../../../i18n/LanguageProvider.tsx'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { CKEditor } from '@ckeditor/ckeditor5-react'
import {
  ClassicEditor, Essentials, Paragraph, Heading, Bold, Italic, Underline, Superscript, Subscript,
  List, Table, TableToolbar, Code, CodeBlock, type EditorConfig,
} from 'ckeditor5'
import 'ckeditor5/ckeditor5.css'
import './editor.css'
import vi from 'ckeditor5/translations/vi.js'
import { outline, vietnameseOutline } from './statement.ts'

function editorConfig(language: 'en' | 'vi', ui: (text: string) => string): EditorConfig {
  return {
    language,
    translations: language === 'vi' ? [vi] : [],
    licenseKey: 'GPL',
    label: ui('Problem statement'),
    placeholder: ui('Describe the task, input, output and constraints…'),
    plugins: [Essentials, Paragraph, Heading, Bold, Italic, Underline, Superscript, Subscript, List,
      Table, TableToolbar, Code, CodeBlock],
    toolbar: { shouldNotGroupWhenFull: true, items: ['undo', 'redo', '|', 'heading', '|', 'bold', 'italic', 'underline', 'superscript',
      'subscript', '|', 'bulletedList', 'numberedList', '|', 'insertTable', 'code', 'codeBlock'] },
    table: { contentToolbar: ['tableColumn', 'tableRow', 'mergeTableCells'] },
    codeBlock: { languages: [
      { language: 'plaintext', label: ui('Plain text') },
      { language: 'cpp', label: 'C++' },
      { language: 'python', label: 'Python' },
    ] },
  }
}

type Props = { value: string; onChange: (html: string) => void; fallback?: ReactNode }

export default function ProblemEditor({ value, onChange, fallback }: Props) {
  const { ui, language } = useLanguage()
  const config = useMemo(() => editorConfig(language, ui), [language, ui])
  const editor = useRef<ClassicEditor | null>(null)
  const [status, setStatus] = useState<'starting' | 'ready' | 'error'>('starting')
  function insertOutline() {
    const instance = editor.current
    const root = instance?.model.document.getRoot()
    if (!instance || !root) return
    const fragment = instance.data.toModel(instance.data.processor.toView(language === 'vi' ? vietnameseOutline : outline))
    instance.model.change(writer => {
      writer.setSelection(root, 'end')
      instance.model.insertContent(fragment)
    })
    instance.editing.view.focus()
  }
  if (status === 'error' && fallback) return fallback
  return <div className="problem-editor">
    <CKEditor id={language} editor={ClassicEditor} data={value} config={config}
      onReady={instance => { editor.current = instance; setStatus('ready') }}
      onChange={(_, instance) => onChange(instance.getData())}
      onError={() => setStatus('error')} />
    {status === 'error' && <p className="field-error" role="alert">{ui('Editor unavailable. Save the draft and reload this page.')}</p>}
    <button className="text-link" type="button" disabled={status !== 'ready'} onClick={insertOutline}>
      {ui('+ Insert problem template')}
    </button>
  </div>
}
