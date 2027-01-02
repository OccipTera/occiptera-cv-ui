import { ChevronDown, ChevronRight, ExternalLink, TriangleAlert } from 'lucide-react';
import { useId, useState } from 'react';
import { shortCode, type ContractLicence, type TrainingContract } from './contract.ts';
import './ModelLicence.css';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "21 Dec 2026" for an ISO date, or undefined when it is not one. */
function checkedOnText(checkedOn: string): string | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(checkedOn);
  const month = match ? MONTHS[Number(match[2]) - 1] : undefined;
  return match && month ? `${Number(match[3])} ${month} ${match[1]}` : undefined;
}

/** The source as a link in a new tab when it is https, else as plain text: never a link to a script or an insecure page. */
function SourceLink({ source }: { source: string }) {
  let url: URL | undefined;
  try {
    const parsed = new URL(source);
    if (parsed.protocol === 'https:') url = parsed;
  } catch {
    url = undefined;
  }
  if (!url) return <span>{source}</span>;
  return (
    <a href={url.href} target="_blank" rel="noopener noreferrer">
      {url.hostname}
      <ExternalLink aria-hidden="true" />
    </a>
  );
}

/**
 * The licence of the chosen base model, under the Base model field: one line with the code and the hosted-use
 * label, a Details toggle for the full record (the obligations, the date the terms were checked, the source),
 * and the family's warning when it has one. Everything is text: a licence record never becomes markup.
 * Nothing is shown while the models are still loading or when their query failed: there is no licence to read yet.
 * `compact` (the Train tool's panel) words the line as the mock's: the warning icon, the code and the hosted-use
 * consequence, with a lone chevron at the right opening the same record below.
 */
export function ModelLicence({ licence, contract, loading, failed, compact = false }: { licence: ContractLicence | null | undefined; contract: TrainingContract | undefined; loading: boolean; failed: boolean; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  if (loading || failed) return null;
  if (!licence) {
    return (
      <div className="model-licence">
        <p className="licence-line">
          <span className="licence-text">Licence not recorded yet</span>
        </p>
      </div>
    );
  }
  const hosted = contract?.hostedUse.find((entry) => entry.id === licence.commercialHostedUse)?.label ?? licence.commercialHostedUse;
  const obligations = licence.obligations.map((id) => contract?.obligations.find((entry) => entry.id === id)?.label ?? id);
  const checkedOn = checkedOnText(licence.checkedOn);
  const toggle = (
    <button type="button" className={compact ? 'licence-toggle licence-chevron' : 'licence-toggle'} aria-expanded={open} aria-controls={detailsId} aria-label={compact ? 'Details' : undefined} onClick={() => setOpen((shown) => !shown)}>
      {compact ? <ChevronDown aria-hidden="true" /> : (
        <>
          Details
          <ChevronRight aria-hidden="true" />
        </>
      )}
    </button>
  );
  return (
    <div className="model-licence">
      {compact ? (
        <p className="licence-line licence-compact-line">
          {licence.warning ? <TriangleAlert aria-hidden="true" /> : null}
          <span className="licence-text">
            {shortCode(licence.code)}
            {hosted ? `: ${hosted}` : ''}
          </span>
          {toggle}
        </p>
      ) : (
        <p className="licence-line">
          <span className="licence-text">
            <b>Licence:</b> {shortCode(licence.code)}
            {hosted ? ` · ${hosted}` : ''}
          </span>
          {toggle}
        </p>
      )}
      <div className="licence-details" id={detailsId} hidden={!open}>
        <dl>
          <dt>Code</dt>
          <dd>{licence.code}</dd>
          <dt>Weights</dt>
          <dd>{licence.weights}</dd>
        </dl>
        <div>
          <h3>What it asks of you</h3>
          <ul>
            {obligations.map((obligation, index) => (
              <li key={index}>{obligation}</li>
            ))}
          </ul>
        </div>
        <div className="licence-foot">
          {checkedOn ? <span>Terms checked {checkedOn}</span> : null}
          <SourceLink source={licence.source} />
        </div>
        <p className="licence-disclaimer">A summary to help you choose, not legal advice. The vendor's terms are what count.</p>
      </div>
      {/* The old page shows the family warning at all times; the compact line keeps it behind its chevron. */}
      {licence.warning && (!compact || open) ? (
        <p className="preset-note" role="note">
          <TriangleAlert aria-hidden="true" />
          <span>{licence.warning}</span>
        </p>
      ) : null}
    </div>
  );
}
