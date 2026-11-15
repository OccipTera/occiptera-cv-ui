# User guide

How to go from signing in to a trained model. Each job moves through four steps, shown in the
step strip at the top of the job: **Annotate**, **Track & fix**, **Review**, **Use dataset**.
Locked steps light up as you finish the ones before them.

## Sign in and create a job

- Open the app. If sign-in is enabled, click **Sign in** on the sign-in page. When you are
  signed in, your name appears in the top bar; the menu there has **Sign out**.
- On the home page, click **+ New job** (or drop a video on the "Upload a new video" card).
- In the **Create job** dialog:
  - **Labels**: click **+ Add label** for each kind of object you want to track, and give each
    label a name. Each label gets its own colour.
  - **Video**: drag a video onto "Drop a video here" or click **Choose file**. MP4, WebM and
    MOV are accepted, up to 20 GB.
  - Click **Create & start**. The video uploads with a progress bar; if the upload fails, the
    job is kept and **Try again** resumes it.
- When the upload is checked, the job opens on the Annotate step.

## Step 1 — Annotate

This screen is for drawing one box around each object, on the frame where it first appears.

- Move through the video with the timeline, the play button, or the previous/next frame
  buttons. The speed buttons (0.5x to 2x) change playback speed.
- While you hover or drag the timeline, a small picture of that moment shows above it, so you
  can see where you are going. That works for videos uploaded after this feature; older videos
  show the plain slider.
- Pick the label for the box you are about to draw: in the **LABEL** panel on the right, click
  **Change** to pick an existing label, or **+ Add label** to make a new one.
- Click **Draw box** in the toolbar, then drag a box around the object. The box is created with
  the selected label.
- Use **Select** to click boxes, move them, or resize them. **Pan** moves the view.
- The **Objects** list shows every box you have made; click one to jump to its frame.
  **Clear all objects** removes everything.
- Changes save themselves after a moment, or click **Save** (the banner says when something is
  unsaved).
- Keyboard shortcuts (only while the editor has focus, never while typing in a field):
  - Space: play or pause
  - Left / Right arrow: one frame; with Shift held: ten frames
  - B or D: draw mode; V: select mode
  - Delete: remove the selected box
  - Ctrl+Z: undo; Ctrl+Shift+Z or Ctrl+Y: redo; Ctrl+S: save
  - Escape: clear the selection
- Working without a mouse: press Tab until the video area has focus. The keys below apply to a box that has keyboard focus.
  - `[` and `]`: move focus to the previous or next box on the frame
  - Arrow keys: move the focused box by one pixel; with Shift, ten pixels
  - Alt + arrow keys: make the focused box bigger or smaller from its bottom-right corner (Shift for ten pixels)
  - Enter in draw mode: create a box in the middle of the frame, then move and resize it with the keys above
  - Enter or Space on a box: select it
  If you click the video with the mouse, the arrow keys keep stepping frames as before; they move a box only
  while the box itself has keyboard focus.
- When every object on the frame is boxed, click **Continue to Tracking**.

## Step 2 — Track & fix

This screen runs the tracking and shows what needs fixing.

- **1 · TRACKING MODEL**: pick a model card. Bigger models are more accurate and slower.
- **2 · RUN**: click **Start tracking**. A progress bar and the job's terminal show what is
  happening. **Stop** cancels a running run. When a run has finished you can **Track again**.
- When tracking finishes, a quality check runs automatically. **3 · FIX FLAGGED FRAMES** shows
  how many frames need attention.
  - If frames are flagged, click **Review flagged frames** (or click a flagged thumbnail).
  - If everything passed, click **Continue to Review**.

### Fixing flagged frames

- A strip shows the flagged frames. Click one to open it; **Next →** and **← Previous** move
  through them. The **Show** list filters them: To check, All, Accepted, Re-anchored, Ignored,
  Not visible.
- The frame shows what was found (red chips are errors, yellow are warnings).
- To fix it: drag the wrong box into place, pick the object in the **FIX** panel, and click
  **Re-annotate from this frame**. Tracking restarts that one object from this frame; the other
  objects are untouched. **Clear box** removes your box edit.
- Or skip the frame: in **OR SKIP THIS FRAME**, click **Accept frame** (keep it as is),
  **Ignore frame** (leave it out of the dataset), or **Object not visible** (that object is
  absent here). **Restore frame** / **Restore object** puts a skipped frame back.
- You can pick several frames in the strip and apply a skip to all of them at once
  (**Select all to check** picks every frame still to check).
- **Run the check again** repeats the quality check; **Reset the check** puts every frame back
  to "To check" (your box corrections are kept).
- When the frames are dealt with, click **Continue to Review**.

## Step 3 — Review

This screen walks through the whole dataset, frame by frame, so you can correct anything the
tracking still got wrong.

- Move with the frame buttons (first, back 10, previous, next, forward 10, last), the slider,
  or by typing a frame number.
- Drag a box to move or resize it. The **Boxes on this frame** list shows each box and marks
  the ones you changed.
  - **Undo my changes on this frame** reverts this frame.
  - **Use the tracked boxes** goes back to what tracking produced.
- The exclude button (the crossed-out circle) leaves the current frame out of the dataset;
  click it again to put the frame back. Excluded frames are shown dimmed with
  "Left out of training".
- **Dataset summary** shows how many frames are included and excluded.
- Edits save themselves after a moment, or click **Save**.
- Keyboard shortcuts (while the review screen has focus): Left / Right arrow for one frame
  (Shift for ten), E to leave the frame out or put it back, Ctrl+S to save.
- When you are done, click **Finish review** and confirm in the dialog. The Use dataset step
  opens.

## Step 4 — Use dataset

This screen shows what your dataset contains (frames, classes, excluded frames) and what you can
do with it.

### Train a model

- Click **Start** on the **Train a model** card (marked Recommended).
- In **Training setup** you can see the base model and click **Change** to pick another.
  **Edit settings** opens the epochs, batch size and image size fields; **Done** closes them.
- Click **Start training**. The **Progress** panel shows the epoch, a progress bar, and a chart
  of box loss (lower is better) and mAP50-95 (higher is better). **Stop training** cancels a run.
- When a run completes, the **Result** panel says "Training complete." and **Download model**
  gives you the weights. **Recent runs** lists past runs; click one to see its chart again.
- Click **Finish** when you are done.

### Export dataset

- Click **Export** on the **Export dataset** card (or the **Export** button on a job card).
- The **Export dataset** window shows the dataset as a file tree — YOLO, COCO JSON, Pascal VOC
  or mask PNGs, with a train/validation split — and lets you preview and download files.

### The other cards

The hub also lists **Reinforcement learning**, **Auto-label more videos**, **Augment dataset**,
**Dataset health check**, **Evaluate a model**, **Test on a new video**, **Version and share**
and **Build a pipeline**. These open their own pages; most are not configured yet and say so.
