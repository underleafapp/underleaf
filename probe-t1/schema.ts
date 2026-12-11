const [repo] = process.argv.slice(2)
const { NATIVE_ELEMENT_EDITABLE_PROPERTY_SCHEMAS: S } = await import(`${repo}/packages/document-core/src/schema.ts`)
const f = S.terminal?.lineNumbers
console.log(JSON.stringify({ ts_property: f && f.safeParse(true).success && f.safeParse(false).success && !f.safeParse("yes").success ? 1 : 0 }))
