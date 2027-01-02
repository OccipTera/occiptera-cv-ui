import { useQuery } from '@tanstack/react-query';
import { Check, Copy, Download, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useServices } from '@/app/services.tsx';
import { Button } from '@/shared/ui/Button.tsx';
import { Modal } from '@/shared/ui/Modal.tsx';
import { toast } from '@/shared/ui/toast.ts';
import { machinesOptions, useCreatePairingCode } from './queries.ts';
import { gpuLine, type Machine } from './types.ts';
import './AddMachineModal.css';

/** The footer: the troubleshooting hint on the left, Close (or Done) on the right. */
function AddMachineFooter({ docsUrl, done, onClose }: { docsUrl: string | undefined; done: boolean; onClose: () => void }) {
  const hint = 'Trouble pairing? Run checks from the tray icon';
  return (
    <div className="add-machine-footer">
      {docsUrl ? <a href={docsUrl}>{hint}</a> : <span className="muted">{hint}</span>}
      <Button variant={done ? 'primary' : 'secondary'} onClick={onClose}>
        {done ? 'Done' : 'Close'}
      </Button>
    </div>
  );
}

/** How often the machine list is re-read while the modal waits for the new machine. */
export const pairingPollMs = 3000;

/**
 * "Add a machine": download the connector, pair it with a one-time code (countdown, copy,
 * the command line behind a disclosure), then wait for the machine to appear (the list is
 * re-read every 3 s while the modal is open).
 */
export function AddMachineModal({ onClose }: { onClose: () => void }) {
  const { api, config } = useServices();
  const createCode = useCreatePairingCode();
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const code = createCode.data;
  const expiresAt = code ? Date.parse(code.expiresAt) : null;
  const expired = expiresAt !== null && now >= expiresAt;

  // Make a code when the dialog opens (one per opening; "New code" makes another).
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    createCode.mutate();
  }, [createCode]);

  // The countdown ticks while the code is live.
  useEffect(() => {
    if (expired || expiresAt === null) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expired, expiresAt]);

  // While the modal is open the machine list re-reads itself, so step 3 turns into "connected"
  // as soon as a machine that was not there when the modal opened appears.
  const machines = useQuery({ ...machinesOptions(api), refetchInterval: pairingPollMs });
  // The machines that existed when the modal opened, captured once on the first list read.
  const before = useRef<Set<string> | null>(null);
  const [appeared, setAppeared] = useState<Machine | null>(null);
  useEffect(() => {
    const items = machines.data?.items;
    if (!items) return;
    if (before.current === null) before.current = new Set(items.map((m) => m.machineId));
    const fresh = items.find((m) => !before.current!.has(m.machineId));
    if (fresh && (!appeared || fresh.machineId !== appeared.machineId)) setAppeared(fresh);
  }, [machines.data, appeared]);

  const downloadUrl = config.connectorDownloadUrl;
  const linuxUrl = config.connectorLinuxDownloadUrl;
  const docsUrl = config.connectorDocsUrl;

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
      toast.success(`${what} copied.`, `copy-${what.toLowerCase()}`);
    } catch {
      toast.error(`Could not copy the ${what.toLowerCase()}.`, `copy-failed`);
    }
  };

  const remaining = expiresAt !== null && !expired ? Math.max(0, Math.floor((expiresAt - now) / 1000)) : 0;
  const countdown = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;

  const isLinux = typeof navigator !== 'undefined' && /linux/i.test(navigator.userAgent);

  return (
    <Modal title="Add a machine" onClose={onClose} footer={<AddMachineFooter docsUrl={docsUrl} done={appeared !== null} onClose={onClose} />}>
      <ol className="add-machine-steps">
        <li className="add-machine-step">
          <span className="add-machine-step-num" aria-hidden="true">1</span>
          <div className="add-machine-step-body">
            <div>
              <div className="add-machine-step-title">Download the connector</div>
              <div className="muted add-machine-step-sub">On the computer with the NVIDIA GPU. About 60 MB. Windows asks for administrator once.</div>
            </div>
            <div className="add-machine-download">
              {downloadUrl ? (
                <a className="btn btn-primary" href={downloadUrl}>
                  <Download aria-hidden="true" />
                  Download for Windows
                </a>
              ) : (
                <span className="muted">Download the connector from the documentation site.</span>
              )}
              {linuxUrl ? (
                <a className="btn btn-secondary" href={linuxUrl}>
                  Linux
                </a>
              ) : null}
              {!downloadUrl && docsUrl ? (
                <a href={docsUrl}>Documentation</a>
              ) : null}
            </div>
          </div>
        </li>

        <li className="add-machine-step">
          <span className="add-machine-step-num" aria-hidden="true">2</span>
          <div className="add-machine-step-body">
            <div>
              <div className="add-machine-step-title">Pair it with this code</div>
              <div className="muted add-machine-step-sub">Paste it into the window that opens after you install. It works once.</div>
            </div>
            {createCode.isPending ? (
              <div className="add-machine-code" role="status">
                <LoaderCircle className="spin" aria-hidden="true" />
                <span className="muted">Making your code…</span>
              </div>
            ) : createCode.isError ? (
              <div className="add-machine-code" role="alert">
                <span>The code could not be made.</span>
                <Button size="sm" onClick={() => createCode.mutate()}>Try again</Button>
              </div>
            ) : expired ? (
              <div className="add-machine-code" role="status">
                <span className="add-machine-code-expired">This code expired</span>
                <Button size="sm" onClick={() => createCode.mutate()}>New code</Button>
              </div>
            ) : code ? (
              <>
                <div className="add-machine-code">
                  <span className="add-machine-code-text" aria-label={`Pairing code ${code.code}`}>{code.code}</span>
                  <span className="muted add-machine-code-countdown" aria-live="polite">Expires in {countdown}</span>
                  <Button size="sm" icon={copied ? <Check /> : <Copy />} aria-label="Copy the pairing code" onClick={() => void copy(code.code, 'The pairing code')}>
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                </div>
                <details className="add-machine-cli" open={isLinux}>
                  <summary>Use the command line instead</summary>
                  <div className="add-machine-cli-row">
                    <code>{code.command}</code>
                    <Button size="sm" icon={<Copy />} aria-label="Copy the command" onClick={() => void copy(code.command, 'The command')} />
                  </div>
                  <span className="muted add-machine-step-sub">For Linux, or a silent install by your IT department.</span>
                </details>
              </>
            ) : null}
          </div>
        </li>

        <li className="add-machine-step">
          <span className="add-machine-step-num" aria-hidden="true">3</span>
          <div className="add-machine-step-body">
            <div>
              <div className="add-machine-step-title">{appeared ? 'Ready to use' : 'Wait for it here'}</div>
              <div className="muted add-machine-step-sub">{appeared ? 'Choose Linked Resources when you track or train.' : 'This updates by itself once the connector has paired.'}</div>
            </div>
            {/* One live region: the machine that connects is announced, the countdown above is not. */}
            <div role="status">
              {appeared ? (
                <div className="add-machine-connected">
                  <Check aria-hidden="true" />
                  <div>
                    <div className="add-machine-connected-title">{appeared.name} is connected</div>
                    <div className="add-machine-connected-sub">{gpuLine(appeared)}</div>
                  </div>
                </div>
              ) : (
                <div className="add-machine-waiting">
                  <span className="add-machine-waiting-dot" aria-hidden="true" />
                  Waiting
                </div>
              )}
            </div>
          </div>
        </li>
      </ol>
    </Modal>
  );
}
