import { Link } from '@tanstack/react-router';
import { CircleCheck } from 'lucide-react';
import { OPTION_GROUPS, OPTIONS } from './registry.ts';

/**
 * What can be done with a version, as cards in two groups. It sits at the foot of the dataset page and follows the chosen version. A
 * card for an option that is not built yet says so and cannot start anything; the others open their page. Export shows a tick when it
 * has already been used on this version; Train always offers a fresh Start, so it is never marked used.
 */
export function OptionCards({ datasetId, versionId, versionName, used }: { datasetId: string; versionId: string; versionName: string; used: ReadonlySet<string> }) {
  return (
    <section className="opt-section" aria-label={`Use ${versionName}`}>
      {OPTION_GROUPS.map((group) => (
        <div key={group.id} className="opt-group">
          <div className="opt-group-head">
            <h2 className="opt-group-title">{group.title}</h2>
            <span className="muted">{group.hint}</span>
          </div>
          <ul className="opt-cards" aria-label={group.title}>
            {OPTIONS.filter((option) => option.group === group.id).map((option) => {
              const soon = option.status === 'soon';
              // Train always starts a fresh session, so it is never marked used; Export keeps its "used" state.
              const isUsed = option.id !== 'train' && used.has(option.id);
              return (
                <li key={option.id} className={`opt-card${soon ? ' soon' : ''}`}>
                  <div className="opt-card-top">
                    <span className="opt-card-icon" aria-hidden="true">
                      <option.icon />
                    </span>
                    {soon ? (
                      <span className="opt-badge">Coming soon</span>
                    ) : isUsed ? (
                      <span className="opt-badge used">
                        <CircleCheck aria-hidden="true" /> Used on {versionName}
                      </span>
                    ) : option.tag ? (
                      <span className="opt-badge">{option.tag}</span>
                    ) : null}
                  </div>
                  <span className="opt-card-title">{option.title}</span>
                  <span className="muted opt-card-description">{option.description}</span>
                  {soon ? (
                    <span className="btn btn-sm opt-card-start disabled" aria-disabled="true" title="Coming soon">
                      Start
                    </span>
                  ) : (
                    <Link
                      to="/datasets/$datasetId/$versionId/$optionId"
                      params={{ datasetId, versionId, optionId: option.id }}
                      className={`btn btn-sm opt-card-start${isUsed ? '' : ' btn-primary'}`}
                      aria-label={`${option.title} on ${versionName}`}
                    >
                      {option.id === 'export' ? (isUsed ? 'Export again' : 'Export') : option.id === 'experiment' ? 'Compare' : isUsed ? 'Start again' : 'Start'}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
