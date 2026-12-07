/** Detent proportional diff tick indicator: green added, brand modified, red removed. */
export function DiffTicks({
  added,
  changed,
  removed,
  slots = 14,
}: {
  added: number;
  changed: number;
  removed: number;
  slots?: number;
}) {
  const total = added + changed + removed;
  if (total === 0) return null;
  const scale = total > slots ? slots / total : 1;
  const a = added > 0 ? Math.max(1, Math.round(added * scale)) : 0;
  const c = changed > 0 ? Math.max(1, Math.round(changed * scale)) : 0;
  const r = removed > 0 ? Math.max(1, Math.round(removed * scale)) : 0;
  return (
    <span className="flex h-2.5 shrink-0 items-end gap-[2px]" aria-hidden="true">
      {Array.from({ length: slots }, (_, i) => {
        const isAdd = i < a;
        const isChanged = !isAdd && i < a + c;
        const isDel = !isAdd && !isChanged && i < a + c + r;
        const active = isAdd || isChanged || isDel;
        const background = isAdd
          ? 'var(--dt-ok)'
          : isChanged
            ? 'var(--brand)'
            : isDel
              ? 'var(--destructive)'
              : 'var(--line-strong)';
        return (
          <span
            key={i}
            className="block w-[1.5px] rounded-full transition-[height,background-color] duration-200"
            style={{ height: active ? 10 : 5, background }}
          />
        );
      })}
    </span>
  );
}
