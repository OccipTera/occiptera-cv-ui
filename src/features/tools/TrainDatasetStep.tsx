import { HeaderTitle } from '@/app/frame.tsx';
import { DatasetPicker } from './DatasetPicker.tsx';
import './tools.css';

/** The Train tool's first step: a searchable list of the person's datasets; choosing a ready one opens the Train page for it. */
export function TrainDatasetStep() {
  return (
    <>
      <HeaderTitle title="Train a model" trail={{ label: 'Tools', link: { to: '/tools' } }} />
      <div className="train-step">
      <section className="train-step-card" aria-label="Dataset">
        <div className="train-step-head">
          <span className="train-step-num" aria-hidden="true">
            1
          </span>
          <h2>Dataset</h2>
        </div>
        <DatasetPicker linkFor={(d) => ({ to: '/datasets/$datasetId/$versionId/$optionId', params: { datasetId: d.datasetId, versionId: d.newestVersion?.versionId ?? '', optionId: 'train' } })} />
      </section>
      </div>
    </>
  );
}