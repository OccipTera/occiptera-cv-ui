import { useState } from 'react';
import { Button } from '@/shared/ui/Button.tsx';

interface Step {
  title: string;
  body: string;
}

const STEPS: Step[] = [
  { title: 'Welcome to OccipTera Foundry', body: 'OccipTera Foundry turns a handful of hand-drawn boxes into a dense, reviewable training dataset. Four steps take you from a raw video to a trained model — all in one place.' },
  { title: '1 · Annotate', body: 'Draw bounding boxes on the video frames. Pick an object class, then drag a box on the canvas — use scroll to zoom and drag to pan. Every box you draw appears in the Objects list on the right.' },
  { title: '2 · Track & fix', body: 'Pick a SAM 2 model and start tracking — the model propagates your boxes across every frame. Progress and backend logs stream live below. Afterwards, fix any flagged frames: adjust boxes inline, or mark them accepted / not visible / ignored.' },
  { title: '3 · Review', body: 'Step through the dataset frame by frame. Exclude any frames you do not want in the dataset, and check the per-frame boxes on the right. When you are happy, finish the review.' },
  { title: '4 · Use dataset', body: 'Your dataset is ready — pick any path. Start with "Train a model": choose a dataset and a base YOLO model, then start training. Watch the epoch progress and loss / accuracy charts live, and download your trained model when it finishes. You can come back and take another path later.' },
  { title: 'Settings', body: 'Use the gear icon anytime to change the theme, the label colours and the training defaults.' },
];

const STORAGE_KEY = 'onboarding_done';

/** First visit only: has this browser finished (or skipped) the tour before? */
export function shouldShowOnboarding(): boolean {
  try {
    return !window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return false; // storage blocked: do not nag on every page load
  }
}

/** The guided tour: a short walk through the four steps. Skip or finish remembers that it was seen. */
export function Onboarding({ onClose }: { onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const step = STEPS[index]!;
  const last = index === STEPS.length - 1;

  function finish() {
    try {
      window.localStorage.setItem(STORAGE_KEY, '1');
    } catch {
      // seen for now; it may show again next visit
    }
    onClose();
  }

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
            <Button variant="ghost" onClick={finish}>
              Skip
            </Button>
            <div className="onboarding-nav">
              {index > 0 ? <Button onClick={() => setIndex(index - 1)}>Back</Button> : <span />}
              <Button variant="primary" onClick={() => (last ? finish() : setIndex(index + 1))}>
                {last ? 'Get started' : 'Next'}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
