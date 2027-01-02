import { useState } from 'react';
import { Button } from '@/shared/ui/Button.tsx';

interface Step {
  title: string;
  body: string;
}

const STEPS: Step[] = [
  { title: 'Welcome to OccipLab', body: 'OccipLab turns a handful of hand-drawn boxes into a dense, reviewable training dataset. The side panel at the left holds Home, Jobs, Datasets, Models, Tools and Runs, then Linked Resources — your own machines that can run tracking and training. Tools groups its cards by what you start from: Train is pinned under it at first, and Evaluate and Export sit in the same group. Runs lists every run, with its filters, and finished training runs can be compared. Search (Ctrl K) is at the top of the panel, Help and Settings at the bottom. Home shows your Runs and Compute. Four steps take you from a raw video to a trained model — all in one place.' },
  { title: '1 · Annotate', body: 'Draw bounding boxes on the video frames. Pick an object class, then drag a box on the canvas — use scroll to zoom and drag to pan. Every box you draw appears in the Objects list on the right.' },
  { title: '2 · Track & fix', body: 'Pick a SAM 2 model and start tracking — the model propagates your boxes across every frame. Progress and backend logs stream live below. Afterwards, fix any flagged frames: adjust boxes inline, or mark them accepted / not visible / ignored.' },
  { title: '3 · Review', body: 'Step through the dataset frame by frame. Exclude any frames you do not want in the dataset, and check the per-frame boxes on the right. When you are happy, finish the review.' },
  { title: '4 · Use dataset', body: 'Your dataset is ready. Its page has tabs — Images, Health, Runs and Overview — and the header holds Evaluate, Export and Train for the chosen version. The Health tab shows the checks and their warnings; warnings never block training, they only say what to look at. Train fine-tunes a model on the version: choose a base model, start training, and download the model when it finishes. Evaluate scores a trained model on the version; Export gives you the labels. The Runs tab lists this dataset\'s runs, and the Runs page in the side panel lists them all.' },
  { title: 'Training', body: 'Training starts on the Train page: pick the dataset version to train on and read its health warnings, then choose a preset — Fast, Balanced or Best — or the settings in the panel on the right, and where to run. Start training opens the run\'s page, which shows the progress and the results as they come. When a run ends, Change and train again opens the Train page with that run\'s settings; a failed or stopped run offers Train again.' },
  { title: 'Settings', body: 'Settings is in the side panel: the theme, the label colours, whether the output panel stays closed inside a job, and a browser notification when a run ends. It also links to Linked Resources.' },
];

/** The guided tour: a short walk through the steps, opened from the Help button. Skip or Get started closes it. */
export function Onboarding({ onClose }: { onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const step = STEPS[index]!;
  const last = index === STEPS.length - 1;

  return (
    <div className="onboarding-root" role="dialog" aria-modal="true" aria-label="Guided tour">
      <div className="onboarding-body">
        <div className="onboarding-step">
          <div className="onboarding-progress">
            Step {index + 1} of {STEPS.length}
          </div>
          <h2>{step.title}</h2>
          <p>{step.body}</p>
          <div className="onboarding-dots">
            {STEPS.map((_, i) => (
              <span key={i} className={`dot${i === index ? ' active' : ''}`} />
            ))}
          </div>
          <div className="onboarding-actions">
            <Button variant="ghost" onClick={onClose}>
              Skip
            </Button>
            <div className="onboarding-nav">
              {index > 0 ? <Button onClick={() => setIndex(index - 1)}>Back</Button> : <span />}
              <Button variant="primary" onClick={() => (last ? onClose() : setIndex(index + 1))}>
                {last ? 'Get started' : 'Next'}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
