import { FIELD } from '@/components/ui/inspector';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const PAPER_SIZES = [
  { id: 'a4', label: 'A4', desc: '210 × 297 mm' },
  { id: 'us-letter', label: 'US Letter', desc: '8.5 × 11 in' },
  { id: 'legal', label: 'Legal', desc: '8.5 × 14 in' },
  { id: 'a3', label: 'A3', desc: '297 × 420 mm' },
  { id: 'a5', label: 'A5', desc: '148 × 210 mm' },
  { id: 'b5', label: 'B5', desc: '176 × 250 mm' },
] as const;

/** The paper a document is set on, or that new ones start with. */
export function PaperSelect({ value, onChange }: { value: string | undefined; onChange: (paperSize: string) => void }) {
  return (
    <Select value={value ?? 'a4'} onValueChange={(paperSize) => paperSize && onChange(paperSize)}>
      <SelectTrigger size="sm" aria-label="Paper size" className={FIELD}>
        <SelectValue>{(id: string | null) => PAPER_SIZES.find((paper) => paper.id === id)?.label ?? id}</SelectValue>
      </SelectTrigger>
      <SelectContent align="end" alignItemWithTrigger={false}>
        {PAPER_SIZES.map((paper) => (
          <SelectItem key={paper.id} value={paper.id} className="text-xs">
            {paper.label}
            <span className="ml-auto pl-3 text-2xs text-muted-foreground">{paper.desc}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
