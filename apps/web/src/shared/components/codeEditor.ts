import { editor, languages, Range } from 'monaco-editor/esm/vs/editor/editor.api.js'
import 'monaco-editor/esm/vs/editor/browser/coreCommands.js'
import 'monaco-editor/esm/vs/editor/contrib/bracketMatching/browser/bracketMatching.js'
import 'monaco-editor/esm/vs/editor/contrib/clipboard/browser/clipboard.js'
import 'monaco-editor/esm/vs/editor/contrib/comment/browser/comment.js'
import 'monaco-editor/esm/vs/editor/contrib/find/browser/findController.js'
import 'monaco-editor/esm/vs/editor/contrib/indentation/browser/indentation.js'
import 'monaco-editor/esm/vs/editor/contrib/linesOperations/browser/linesOperations.js'
import 'monaco-editor/esm/vs/editor/contrib/multicursor/browser/multicursor.js'
import 'monaco-editor/esm/vs/editor/contrib/snippet/browser/snippetController2.js'
import 'monaco-editor/esm/vs/editor/contrib/suggest/browser/suggestController.js'
import 'monaco-editor/esm/vs/editor/contrib/tokenization/browser/tokenization.js'
import 'monaco-editor/esm/vs/editor/contrib/toggleTabFocusMode/browser/toggleTabFocusMode.js'
import 'monaco-editor/esm/vs/editor/contrib/wordOperations/browser/wordOperations.js'
import 'monaco-editor/esm/vs/basic-languages/cpp/cpp.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/python/python.contribution.js'
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker.js?worker'
import type { Language } from '../api/v2/types.ts'

self.MonacoEnvironment = { getWorker: () => new EditorWorker() }
export { Range }
export type CodeEditor = editor.IStandaloneCodeEditor

export function createCodeEditor(host: HTMLElement, value: string, language: Language, ariaLabel: string, readOnly: boolean) {
  const view = editor.create(host, {
    value, language, ariaLabel,
    theme: 'vs-dark', automaticLayout: true, minimap: { enabled: false },
    readOnly: readOnly, scrollBeyondLastLine: false, fontSize: 14, lineHeight: 22,
    padding: { top: 12, bottom: 12 }, lineNumbersMinChars: 3, folding: false,
    detectIndentation: false, tabSize: 4, insertSpaces: true, autoIndent: 'full',
    autoClosingBrackets: 'always', wordBasedSuggestions: 'currentDocument',
    unicodeHighlight: { ambiguousCharacters: false }, contextmenu: false,
  })
  const model = view.getModel()!
  model.setEOL(editor.EndOfLineSequence.LF)
  const keywords = language === 'cpp'
    ? 'auto bool break char class const continue double else float for if int long namespace return string struct using vector void while'
    : 'and break class continue def elif else False for if import in input int len list None not or pass print range return True while'
  const completions = languages.registerCompletionItemProvider(language, {
    provideCompletionItems(document, position) {
      if (document !== model) return
      const word = document.getWordUntilPosition(position)
      const range = new Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn)
      return { suggestions: keywords.split(' ').map(label => ({
        label, range, insertText: label, kind: languages.CompletionItemKind.Keyword,
      })) }
    },
  })
  view.onDidDispose(() => completions.dispose())
  return view
}
