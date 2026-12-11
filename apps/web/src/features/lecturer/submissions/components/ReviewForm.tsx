import { useState } from 'react'

export function ReviewForm() {
  const [note, setNote] = useState('')
  const [saved, setSaved] = useState(false)
  return <section className="panel"><div className="panel-heading"><div><h2>Lecturer review</h2><p>Local mock · review notes are not saved.</p></div></div><label className="field">Review note<textarea onChange={(event) => { setNote(event.target.value); setSaved(false) }} placeholder="Add a note for this synthetic review…" rows={3} value={note}/></label><div className="form-actions"><button className="button button-primary" disabled={!note.trim()} onClick={() => setSaved(true)} type="button">Preview note</button></div>{saved && <p className="inline-note" role="status">Note previewed locally. Nothing was submitted.</p>}</section>
}
