import { similarityPreview } from '../../../../mocks/fixtures/similarity.ts'

export function MatchedCodeViewer() {
  return <section className="panel code-panel"><div className="panel-heading"><div><h2>Source preview</h2><p>Synthetic sample · no submitted code is executed.</p></div></div><div className="code-toolbar"><span>{similarityPreview.codeFilename}</span><span>Synthetic source</span></div><pre><code>{similarityPreview.source}</code></pre></section>
}
