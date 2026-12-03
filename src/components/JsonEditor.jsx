import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { basicSetup } from 'codemirror'
import { EditorView, keymap, placeholder as cmPlaceholder } from '@codemirror/view'
import { EditorState, Prec } from '@codemirror/state'
import { json } from '@codemirror/lang-json'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'

// Token colors come from CSS variables (see index.css), so the editor follows light/dark mode.
const jsonHighlight = HighlightStyle.define([
  { tag: t.propertyName, color: 'var(--json-key)' },
  { tag: t.string, color: 'var(--json-string)' },
  { tag: t.number, color: 'var(--json-number)' },
  { tag: [t.bool, t.null], color: 'var(--json-literal)', fontWeight: '500' },
  { tag: [t.brace, t.squareBracket, t.separator, t.punctuation], color: 'var(--json-punct)' },
  { tag: t.invalid, color: 'var(--color-error)' },
])

const editorTheme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: '12.5px',
    color: 'var(--text-primary)',
    backgroundColor: 'var(--bg-card)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.6' },
  '.cm-content': { caretColor: 'var(--accent)', padding: '6px 0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)' },
  '.cm-gutters': {
    backgroundColor: 'var(--bg-input)',
    color: 'var(--text-tertiary)',
    borderRight: '1px solid var(--border)',
  },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 6px 0 10px', minWidth: '3ch' },
  '.cm-foldGutter .cm-gutterElement': { padding: '0 4px', cursor: 'pointer' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--accent) 6%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--accent) 10%, transparent)', color: 'var(--text-primary)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 22%, transparent) !important',
  },
  '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--accent-2) 18%, transparent)' },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'color-mix(in srgb, var(--accent) 20%, transparent)', outline: 'none' },
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--bg-input)',
    border: '1px solid var(--border-strong)',
    color: 'var(--text-secondary)',
    padding: '0 4px',
    borderRadius: '4px',
  },
  '.cm-placeholder': { color: 'var(--text-tertiary)', fontStyle: 'normal' },
  '.cm-tooltip': { backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-primary)' },
  '.cm-panels': { backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)', borderColor: 'var(--border)' },
  '.cm-textfield': { backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-strong)', color: 'var(--text-primary)' },
  '.cm-button': { backgroundImage: 'none', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-strong)', color: 'var(--text-primary)' },
})

/**
 * GeoJSON text editor with syntax colors, line numbers and folding.
 * The document lives inside CodeMirror (not React state) so typing in a multi-MB file doesn't
 * re-render the viewer. The parent loads text by bumping `version`, and reads it with ref.getText().
 */
const JsonEditor = forwardRef(function JsonEditor({ text, version, onEdit, onSubmit, placeholder }, ref) {
  const hostRef = useRef(null)
  const viewRef = useRef(null)
  const onEditRef = useRef(onEdit)
  const onSubmitRef = useRef(onSubmit)
  onEditRef.current = onEdit
  onSubmitRef.current = onSubmit

  const extensions = useRef([
    basicSetup,
    json(),
    Prec.high(syntaxHighlighting(jsonHighlight)),
    editorTheme,
    EditorState.tabSize.of(2),
    // Ctrl/Cmd+Enter applies the JSON to the map
    Prec.highest(keymap.of([{ key: 'Mod-Enter', run: () => { onSubmitRef.current?.(); return true } }])),
    EditorView.updateListener.of((update) => {
      if (update.docChanged && update.transactions.some((tr) => tr.isUserEvent('input') || tr.isUserEvent('delete') || tr.isUserEvent('undo') || tr.isUserEvent('redo') || tr.isUserEvent('move'))) {
        onEditRef.current?.(update.state.doc.length)
      }
    }),
    EditorView.contentAttributes.of({ 'aria-label': 'GeoJSON editor' }),
    cmPlaceholder(placeholder ?? 'Paste GeoJSON here, drop a file on the map, or draw a shape…'),
  ]).current

  useEffect(() => {
    const view = new EditorView({
      parent: hostRef.current,
      state: EditorState.create({ doc: text ?? '', extensions }),
    })
    viewRef.current = view
    return () => view.destroy()
    // Created once; later loads go through the `version` effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Loading new text (file import, example, map edits) replaces the document and its undo history
  useEffect(() => {
    const view = viewRef.current
    if (!view || version === 0) return
    view.setState(EditorState.create({ doc: text ?? '', extensions }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version])

  useImperativeHandle(ref, () => ({
    getText: () => viewRef.current?.state.doc.toString() ?? '',
    setText: (next) => {
      const view = viewRef.current
      if (!view) return
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next }, userEvent: 'input.format' })
    },
    focus: () => viewRef.current?.focus(),
  }), [])

  return <div ref={hostRef} className="geoio-json-editor" />
})

export default JsonEditor
