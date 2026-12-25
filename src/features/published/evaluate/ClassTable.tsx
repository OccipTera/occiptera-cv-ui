import { type CSSProperties } from 'react';
import { DEFAULT_PALETTE } from '@/shared/lib/color.ts';
import { count } from './format.ts';
import type { EvaluationDocument } from './queries.ts';

/** The colour of a class in a list: the same palette the sample predictions use, by the class's place in the document. */
export const classColour = (classId: number) => DEFAULT_PALETTE[classId % DEFAULT_PALETTE.length]!;

const score = (value: number) => value.toFixed(2);

/**
 * One row per class both the model and the version have, weakest class first (by mAP50-95). Class names are the user's text and are
 * rendered as text only. The weakest class's mAP50-95 is marked when there is more than one class to compare it with.
 */
export function ClassTable({ doc }: { doc: EvaluationDocument }) {
  const rows = [...doc.perClass].sort((a, b) => a.map5095 - b.map5095 || a.classId - b.classId);
  return (
    <div className="dt-wrap">
      <table className="dt">
        <thead>
          <tr>
            <th scope="col">Class</th>
            <th scope="col" className="num">Objects</th>
            <th scope="col" className="num">Frames</th>
            <th scope="col" className="num">Precision</th>
            <th scope="col" className="num">Recall</th>
            <th scope="col" className="num">mAP50</th>
            <th scope="col" className="num">mAP50-95</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.classId}>
              <td>
                <span className="ev-cname">
                  <i style={{ '--c': classColour(row.classId) } as CSSProperties} aria-hidden="true" />
                  {doc.classes[row.classId]?.name ?? `Class ${row.classId}`}
                </span>
              </td>
              <td className="num">{count(row.objects)}</td>
              <td className="num">{count(row.frames)}</td>
              <td className="num">{score(row.precision)}</td>
              <td className="num">{score(row.recall)}</td>
              <td className="num">{score(row.map50)}</td>
              <td className={`num${index === 0 && rows.length > 1 ? ' ev-weak' : ''}`}>{score(row.map5095)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
