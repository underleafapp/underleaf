/** A miniature diagram of the edge affected by the table command. */
const edges = {
  top: 'M2 2H14', right: 'M14 2V14', bottom: 'M2 14H14', left: 'M2 2V14',
  outer: 'M2 2H14V14H2Z', none: '',
};

export function CellBorderIcon({ side }: { side: keyof typeof edges }) {
  return (
    <svg aria-hidden className="size-4" viewBox="0 0 16 16" fill="none" stroke="currentColor">
      <path strokeDasharray="1 2" d="M2 2H14V14H2ZM2 8H14M8 2V14" />
      {edges[side] && <path strokeWidth="1.5" strokeLinecap="round" d={edges[side]} />}
    </svg>
  );
}
