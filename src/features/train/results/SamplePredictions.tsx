import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useApi } from '@/app/services.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { trainingRunPredictionsOptions } from '../runs.ts';

/**
 * The run's sample-prediction pictures: one wide card under the confusion matrix, shown only once the
 * short-lived links have come back (nothing while they load or when none arrive). A picture that fails
 * to load asks for a new set of links: one refetch per burst of failures, and never more than two per
 * mounted card, so a dead link cannot loop.
 */
export function SamplePredictions({ runId, title, help }: { runId: string; title: string; help: string }) {
  const api = useApi();
  const { data, refetch } = useQuery(trainingRunPredictionsOptions(api, runId));
  const [open, setOpen] = useState<number | null>(null);
  const refetches = useRef(0);
  const refetching = useRef(false);

  const links = data ?? [];
  if (links.length === 0) return null;
  const alt = (i: number) => `Sample prediction ${i + 1} of ${links.length}`;

  // Several pictures failing together are one burst: they ask for one new set of links, not six.
  const imageFailed = () => {
    if (refetches.current >= 2 || refetching.current) return;
    refetching.current = true;
    refetches.current += 1;
    void refetch().finally(() => {
      refetching.current = false;
    });
  };

  return (
    <section className="res-card res-card-wide" aria-label={title}>
      <h3 className="chart-title">{title}</h3>
      <ul className="res-samples">
        {links.map((link, i) => (
          <li key={link.index}>
            <button type="button" className="res-sample" onClick={() => setOpen(i)}>
              <img src={link.url} alt={alt(i)} onError={imageFailed} />
            </button>
          </li>
        ))}
      </ul>
      <p className="chart-desc">{help}</p>
      {open != null && links[open] ? (
        <Modal title={alt(open)} onClose={() => setOpen(null)} size="xwide">
          <img className="res-sample-large" alt={alt(open)} src={links[open]!.url} onError={imageFailed} />
        </Modal>
      ) : null}
    </section>
  );
}
