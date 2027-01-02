import { Link } from '@tanstack/react-router';
import { useApi } from '@/app/services.tsx';
import { RunsTable, type RunsSelection } from '@/features/runs/RunsTable.tsx';

interface Props {
  datasetId: string;
  selection: RunsSelection;
}

/**
 * The Runs tab of the dataset page: every run of this dataset, all versions, in the same table the Runs page uses,
 * with a link to the same filter on /runs. The table's own states (loading, empty, error, Load more) are its own.
 */
export function RunsTab({ datasetId, selection }: Props) {
  const api = useApi();
  return (
    <RunsTable
      api={api}
      datasetId={datasetId}
      selection={selection}
      header={
        <>
          <h2 className="box-title">Runs on this dataset</h2>
          <Link to="/runs" search={{ dataset: datasetId }} className="box-link">
            Open in Runs
          </Link>
        </>
      }
    />
  );
}
