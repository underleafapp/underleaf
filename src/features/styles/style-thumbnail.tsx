import { memo, useId, useMemo } from 'react';
import { applyStyleValues, type StyleValues } from '@underleaf/document-core/style';
import { buildPrintCssParts } from '@underleaf/document-export/print/print-css';

import type { PublishingSettings } from '@/editor/document/schema';
import { sheetGeometry } from '@/features/page-view/sheet-css';
import { cn } from '@/lib/utils';

const PARAGRAPHS = [
  'Field measurements across three sites show a steady rise in soil moisture over the quarter. This report sets out the readings and compares them with the previous year.',
  'Each site was sampled weekly with calibrated probes at two depths, and readings taken after heavy rain were set aside.',
  'The ridge site rose most, which matches the change in cover crop the year before. The river site barely moved.',
  'We expect the trend to hold through the dry season, though the north site needs a second probe before we can say so with confidence.',
];

function headingNumber(scheme: string | undefined, level: 1 | 2, index: number): string {
  if (!scheme) return '';
  const first = scheme[0] === 'I' ? ['I', 'II', 'III'][index - 1]! : scheme[0] === 'a' ? 'abc'[index - 1]! : String(index);
  if (level === 1) return first;
  return scheme.includes('.') ? `${first}.1` : '';
}

/**
 * A style as a small page: sample text set with the real print stylesheet at
 * full size, then scaled down, so typefaces, leading, indents, heading
 * treatment and table rules show as they will print, on this document's own
 * page layout (paper, columns, numbering).
 */
export const StyleThumbnail = memo(function StyleThumbnail({ values, page, width, className }: {
  values: StyleValues;
  /** The document's publishing settings: the page layout the style is shown on. */
  page?: PublishingSettings;
  /** Rendered width in px. */
  width: number;
  className?: string;
}) {
  const scope = `ul-thumb-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const publishing = useMemo(() => {
    // Only the page layout comes from the document; its cover, title block and watermark would just be noise here.
    const { coverPage: _cover, frontMatter: _front, watermark: _mark, ...layout } = (page ?? {}) as PublishingSettings & Record<string, unknown>;
    return applyStyleValues(layout as PublishingSettings, values, null);
  }, [values, page]);
  const geometry = sheetGeometry(publishing);
  const css = useMemo(() => {
    const parts = buildPrintCssParts(publishing, { title: 'Sample', hasCover: false }, '&');
    // The sample has no fixed height, so two columns balance instead of filling the first.
    return `.${scope} { ${parts.variables} ${parts.rootDeclarations} ${parts.content} .ul-body { column-fill: balance; } }`;
  }, [publishing, scope]);
  const scale = width / geometry.widthPx;
  const layout = { fontSize: values.layout.fontSize, headingNumbering: publishing.headingNumbering, header: publishing.header === true, headerSection: publishing.headerSection === true, pageNumbers: publishing.pageNumbers !== false };
  const number = (level: 1 | 2, index: number) => {
    const label = headingNumber(layout.headingNumbering, level, index);
    return label ? <span className="ul-heading-number">{label}</span> : null;
  };

  return (
    <span
      aria-hidden
      className={cn('relative block overflow-hidden', className)}
      style={{ width, height: geometry.heightPx * scale }}
    >
      <style>{css}</style>
      <span
        className={cn(scope, 'absolute top-0 left-0 block origin-top-left select-none')}
        style={{ width: geometry.widthPx, height: geometry.heightPx, padding: geometry.marginPx, transform: `scale(${scale})` }}
      >
        {layout.header && (
          <span className="absolute flex justify-between" style={{ top: geometry.marginPx * 0.45, left: geometry.marginPx, right: geometry.marginPx, color: 'var(--ul-muted)', fontSize: `${Math.max(7, layout.fontSize - 2)}pt` }}>
            <span>Field Report</span>
            {layout.headerSection && <span>Introduction</span>}
          </span>
        )}
        <header className="ul-span-columns" style={{ textAlign: 'center', marginBottom: '2em' }}>
          <h1 className="ul-front-title" style={{ marginTop: 0 }}>Quarterly Field Report</h1>
          <p style={{ color: 'var(--ul-muted)', textIndent: 0 }}>A. Writer · North Valley Station</p>
        </header>
        <div className="ul-body">
          <h1>{number(1, 1)}Introduction</h1>
          <p className="slate-p">{PARAGRAPHS[0]} See <a>the archive</a> for raw data.</p>
          <p className="slate-p">{PARAGRAPHS[1]}</p>
          <h2>{number(2, 1)}Method</h2>
          <p className="slate-p">{PARAGRAPHS[2]}</p>
          <div className="ul-table">
            <table>
              <tbody>
                <tr><th>Site</th><th>Q2</th><th>Q3</th></tr>
                <tr><td>North</td><td>21.4</td><td>24.9</td></tr>
                <tr><td>River</td><td>30.2</td><td>31.0</td></tr>
                <tr><td>Ridge</td><td>15.8</td><td>19.1</td></tr>
              </tbody>
            </table>
          </div>
          <h1>{number(1, 2)}Results</h1>
          <p className="slate-p">{PARAGRAPHS[3]}</p>
          <p className="slate-p">{PARAGRAPHS[0]}</p>
          <p className="slate-p">{PARAGRAPHS[2]}</p>
        </div>
        {layout.pageNumbers && (
          <span className="absolute inset-x-0 text-center" style={{ bottom: geometry.marginPx * 0.45, color: 'var(--ul-muted)', fontSize: `${Math.max(7, layout.fontSize - 2)}pt` }}>1</span>
        )}
      </span>
    </span>
  );
});
