'use client'

import { withTriggerCombobox } from '@platejs/combobox'
import { createTSlatePlugin, KEYS, type SlateEditor, type TElement } from 'platejs'
import { createPlatePlugin, toPlatePlugin } from 'platejs/react'

import { lazyEditorElement } from '@/components/editor/lazy-element'
import { REFERENCE_INPUT } from '@/components/editor/reference-transforms'

// Chips, the bibliography editor and the picker pull in numbering, BibTeX and
// the LaTeX converter, so they load after the editor shell.
const RefElement = lazyEditorElement(async () => ({ default: (await import('@/components/ui/reference-nodes')).RefElement }))
const CiteElement = lazyEditorElement(async () => ({ default: (await import('@/components/ui/reference-nodes')).CiteElement }))
const BibliographyElement = lazyEditorElement(async () => ({ default: (await import('@/components/ui/bibliography-node')).BibliographyElement }))
const ReferencePickerElement = lazyEditorElement(async () => ({ default: (await import('@/components/ui/reference-picker-node')).ReferencePickerElement }))

export const RefPlugin = createPlatePlugin({
  key: 'ref',
  node: { isElement: true, isInline: true, isVoid: true },
}).withComponent(RefElement)

export const CitePlugin = createPlatePlugin({
  key: 'cite',
  node: { isElement: true, isInline: true, isVoid: true },
}).withComponent(CiteElement)

export const BibliographyPlugin = createPlatePlugin({
  key: 'bibliography',
  node: { isElement: true, isVoid: true },
}).withComponent(BibliographyElement)

/** Transient host for the reference and citation pickers; see `isTransientEditorNode`. */
export const ReferencePickerPlugin = createPlatePlugin({
  key: REFERENCE_INPUT,
  editOnly: true,
  node: { isElement: true, isInline: true, isVoid: true },
}).withComponent(ReferencePickerElement)

/** Typing `[@` opens the citation picker; the picker removes the `[` when it inserts. */
export const CiteTriggerPlugin = toPlatePlugin(createTSlatePlugin({
  key: 'cite_trigger',
  editOnly: true,
  options: {
    trigger: '@',
    triggerPreviousCharPattern: /\[$/,
    triggerQuery: (editor: SlateEditor) => !editor.api.some({ match: { type: editor.getType(KEYS.codeBlock) } }),
    createComboboxInput: () => ({ type: REFERENCE_INPUT, mode: 'cite', trigger: '@', children: [{ text: '' }] }) as TElement,
  },
}).overrideEditor(withTriggerCombobox))

export const ReferencesKit = [RefPlugin, CitePlugin, BibliographyPlugin, ReferencePickerPlugin, CiteTriggerPlugin]
