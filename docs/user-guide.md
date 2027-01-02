# User guide

How to go from signing in to a trained model. Each job moves through four steps, shown in the
step strip at the top of the job: **Annotate**, **Track**, **Review**, **Publish**. A job ends
at Publish: what you do with the published data afterwards (train a model, evaluate it, export
it) happens on the dataset's page, on the Tools page and on the Runs page. Locked steps light up
as you finish the ones before them.
The draft (your boxes and corrections) can be edited at any time; the versions you publish are
frozen.

## Sign in and create a job

- Open the app. If sign-in is enabled, choose Google, Microsoft, Facebook or email on the
  sign-in page. When you are signed in, the account menu in the top bar has **Sign out**.
- On **Home**, click **+ New job** (or drop a video on the "Upload a new video" card).
- In the **Create job** dialog:
  - **Labels**: click **+ Add label** for each kind of object you want to track, and give each
    label a name. Each label gets its own colour.
  - **Video**: drag a video onto "Drop a video here" or click **Choose file**. MP4, WebM and
    MOV are accepted, up to 20 GB.
  - Click **Create & start**. The video uploads with a progress bar; if the upload fails, the
    job is kept and **Try again** resumes it.
- When the upload is checked, the job opens on the Annotate step.

## Home and the side panel

The side panel at the left is on every page. From the top: **Search** (Ctrl K), **Home**, then
**Jobs**, **Datasets** and **Models**, each with its count and its three latest items (click the
arrow to fold a group), then **Tools** (the pinned tools sit under it) and **Runs** (it carries
the number of active runs), then **Linked Resources** with how many of your machines are online,
and at the bottom **Help**, **Settings** and your account. The button in the header collapses the
panel to icons; the app remembers your choice.

**Home** shows, top to bottom:

- **Jobs, Datasets and Models** in one row, each with its count and a link to its page.
- **Runs**: the **Running** tab lists all work in progress (tracking, training, exports and so on)
  with progress, elapsed time and where it runs (the cloud GPU or one of your machines), an
  **Open** link and, when the work can be stopped, a **Stop** button. The **Recent** tab lists
  what finished or failed lately; every row opens its job or model. With nothing running the card
  opens on Recent.
- **Compute**: the cloud GPU and each linked machine, online or offline (with when it was last
  seen), its GPUs, free memory and the work it is doing now.
- **Continue working**: an upload tile (click it or drop a video on it) and your latest jobs. Each
  job shows its three steps, Annotate, Track and Review, and one button for the next step.
- **Latest datasets** and **Latest models**, with links to the full lists.

## Linked Resources

**Linked Resources** (in the side panel; the address is `/settings/machines`) lists the computers
with an NVIDIA GPU that you have linked to run your tracking, re-anchoring and training. The page
explains what a machine needs and how your data is handled, lets you add, rename and remove a
machine, and shows the state of each one. On the Track, Fix and Train pages you can choose to run
on one of them instead of the cloud; Home's Compute card shows what each is doing.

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

## Step 2 — Track

This screen tracks your objects and shows where each one stands.

- The **OBJECTS** table lists every object with its class, its seed frame, its state and how
  many frames it has been tracked on. The states are:
  - **New** — never tracked yet.
  - **Tracking** — in the run that is going now; it cannot be edited or deleted until the run
    ends.
  - **Tracked** — has results.
  - **Stale** — has results, but its seed box or seed frame changed since; its old results stay
    visible until you track it again.
- **TRACKING MODEL**: pick a model card. Bigger models are more accurate and slower.
- **RUN**: click **Track N objects** to track the ones that are new or stale. A progress bar
  and the job's terminal show what is happening; **Stop** cancels a running run. **Re-track
  everything…** tracks every object again and drops all of your corrections — it asks first and
  shows how many corrections would go.
- When tracking finishes, a quality check runs automatically. The **Review flagged frames**
  button takes you to the frames that need a decision.
- When you are done, click **Continue to Review**.

## Step 3 — Review

This is one page with two views over the same frames, switched at the top: **Flagged** and
**All frames**. It opens on Flagged while any frame still needs a decision.

### Flagged frames

The frames the quality check wants a decision on.

- A strip shows the flagged frames. Click one to open it; **Next →** and **← Previous** move
  through them. The list shows every flagged frame with its status mark.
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

### All frames

A walk through the whole dataset, frame by frame, to correct anything the tracking still got
wrong.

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
- When you are done, click **Continue to Publish**.

## Step 4 — Publish

This screen shows what a published version will contain and what still stands in the way.

- **Checklist**: every blocker, with a link to the step that fixes it — objects that still
  need tracking, a tracking run that is still going, flagged frames that need a decision, or
  no frames left after exclusions. When nothing blocks, it says "Everything is ready to
  publish."
- **Dataset**: where the version goes. The first publish of the job names the dataset — a
  name is suggested from the video file name, and you can type another. Later publishes
  default to the job's dataset (the next version); **A new dataset** starts another one.
- **Version**: give the version a name (default `v1`, then `v2`, …), set the validation share
  (5 to 45%) and add optional notes.
- Click **Publish**. The version is built in the background. When it is ready, the page says
  "Published as <dataset> v<n>" with an **Open dataset** link, and notes whether the draft
  has changed since. If the draft has not changed, there is no need to publish again.
- After a publish, the draft carries on: you can keep correcting and publish another version
  when you want.

## The Datasets pages

The **Datasets** page in the side panel lists every dataset you have published, across all your
jobs: the name, the newest version, the job it came from, the frames, the classes and what
has been made from it. A row opens the dataset's page.

### A dataset

The dataset page shows the dataset and its versions. The header holds the name, the version
choice, the chosen version's state and its actions: **Evaluate**, **Export** and **Train**
(they are switched off, with the reason, while the chosen version is not ready), and the "..."
menu holds **Rename**, which changes the dataset's name and nothing else. Below the header are
the tabs:

- **Images**: the version's pictures, every 10th one by default ("Every 10th image" can be
  changed to every image), with filters for split, class and finding. Click a picture to see its
  boxes in the side card, why it is flagged, and **Fix in Review**, which opens that frame in the
  job (it is off when the job is deleted).
- **Health**: the headline, the readiness warnings each with its next step, then every check and
  the four distribution charts. A check that flags frames offers **Show images**, which opens
  Images with that finding chosen. Warnings never block training. The states are none, queued,
  running and failed, with **Check this version** and **Check again**.
- **Runs**: the runs made from this dataset, all versions, in the same table the Runs page uses,
  with a link to the same filter on Runs. Finished training runs can be ticked and compared, as
  on the Runs page.
- **Overview**: the frames, the classes, the train/validation split and the published date of the
  selected version, the readiness warnings, the class balance, the version list and where the
  dataset came from. To change labels, **fix them in the job** (it opens the job's Review step)
  and publish again: that makes the next version. Labels are only ever changed in the job, never
  on the dataset. If the job was deleted, it says so instead — the dataset and its models are
  kept.

### What you can do with a version

The header's **Evaluate**, **Export** and **Train** buttons open the tools for the chosen
version; they are switched off, with the reason, while the version is not ready. The same tools
live on the Tools page, grouped by what you start from.

#### Train a model

Training lives on the Train page and on each run's page. Open **Train** in the dataset page's
header, or the Train tool on the Tools page; both open the Train page with the version chosen.

**The Train page**

- With no dataset chosen, the page asks you to choose one. The dataset card then shows the
  version choice and **Change**, four sample pictures, the boxes per class and the split, and
  the version's health warnings, each with its next step and a **See health** link. Warnings
  never block training.
- **Earlier training runs on this dataset** lists the version's runs with the settings each
  used; **Use settings** copies a run's settings into the panel on the right, and the row then
  reads "In the panel".
- The panel on the right holds the **Preset** choice (Fast, Balanced or Best), the **Base
  model** list, the training fields (Epochs, Batch size and Image size, and under **Advanced**
  Learning rate, Augmentation and Early stopping) and **Where to run**: the cloud GPU or one of
  your machines. Changing a field away from the preset says "Custom, from …" with a **Reset**.
- Click **Start training**. While a run is already going on the version, the page says so and
  offers **Open the run**.

**A training run**

- The run's page shows the progress card (the epoch count, a progress bar and the run's facts),
  the machine it runs on, and the scores and charts, which appear after the first epoch.
  **Stop** cancels a run that is going.
- The panel on the right is locked: it shows the settings the run used, read-only.
- When a run ends, **Change and train again** opens the Train page with those settings; a failed
  or stopped run offers **Train again**, which starts a new run with the same settings.
- A finished run offers **Download** for the weights, **Publish model** (or **Open model** once
  published) and **Compare** with other finished runs of the same task. The model then has its
  own page, and past runs are listed under the dataset.

#### Export a version

- Open **Export** in the dataset page's header, or the Export tool on the Tools page.
- Pick a format — **YOLO** (labels and data.yaml), **COCO JSON** (one JSON file), **Pascal
  VOC** (XML per image) or **Mask PNGs** (one PNG per frame) — and optionally tick **Include
  the frames** to cut the frames out of the video into images.
- Click **Export**. When it is done, **Download** gives you the zip.

### The model page

The **Models** page in the side panel lists every trained model with what it was trained on and
its score; a row opens the model's page. The page shows:

- **Trained on**: the dataset and version it was trained on (a link to them), and the
  settings it used (epochs, batch, image size).
- **Scores**: the final score and the per-epoch chart, with **Download weights** for a
  finished run.
- **Try this model**: runs the model on a video or an image; when the model cannot be run, the
  button is disabled and the reason is written under it. The "..." menu holds what is coming
  soon (Auto-label new videos).

## Tools

The **Tools** page in the side panel is the one list of things you can start, grouped by what you
start from: **From a dataset** (Train a model, Evaluate a model, Export), **From a model** (Try a
model) and **From finished runs** (Compare runs). Search matches the name and the text. Up to
three tools can be pinned to the side panel, under the Tools line; Train is pinned at first, and
the pins are remembered. The coming-soon cards (notebooks, synthetic images, reinforcement
learning) open nothing and cannot be pinned.

## Runs

The **Runs** page in the side panel lists every run in one table: what ran, its dataset and
version, its result or progress, when it started and where it runs. Running and waiting come
first, then newest. The filters live in the address — kind, dataset and status, with stopped runs
among the statuses — so a filtered list can be reloaded and shared. The dataset page's Runs tab
shows the same table for one dataset, with a link to the same filter here.

### Compare runs

- Tick two to five finished training runs of one dataset version and one task; the bar at the
  bottom counts them and names the version. Once you have ticked one, the runs of another task
  cannot be ticked, and after five the rest are full; the row says why.
- Press **Compare** in the bar. The comparison opens at its own address, so it can be reloaded
  and bookmarked; **Change runs** goes back to the Runs table with the same runs ticked.
- Each run gets a letter, A to E, oldest first, and a colour of its own. The letter and the
  colour stay together in the tables and the charts, so colour is never the only cue.
- **Scores** is one row per score and one column per run. The best value in a row is marked
  with a trophy and the word "Best"; when two runs tie, both are marked. The validation
  losses are ranked only when every compared run used the same base model: each framework,
  and each YOLO generation, computes its loss on its own scale, so the lower number of two
  different models means nothing. Otherwise the losses are shown unmarked, with the reason.
- **Settings** is one row per setting, and the rows that differ are highlighted. **Only
  differences** hides the rows that are the same, and says "These runs used the same
  settings." when there is nothing to hide.
- **Curves** draws one chart per kind of curve — loss, precision and recall, accuracy — with
  one line per run and a control to choose the metric. The run's letter sits at the end of
  its line.
- A finished run's page links to it: **Compare with other runs** opens the comparison with
  that run ticked, when the version has another finished run of the same task.

## Doing things out of order

- **Add an object later.** The draft is always editable: go back to **Annotate**, draw the box
  on the frame where the object first appears, and save. The object is **New**; track it from
  the Track step. Objects that already have results are untouched.
- **Fix a frame after tracking.** Go to **Review** and open the frame in **All frames**: drag
  the box into place (it is saved as an override and applied when a version is built), or
  exclude the frame entirely. If the object is wrong from a whole stretch, use **Re-annotate
  from this frame** in the Flagged view instead.
- **Change a class.** Pick the object's label in Annotate. The labels are rewritten and the
  object keeps its results; nothing is re-tracked.
- **Publish again after changes.** Correct anything, then go to **Publish**: the checklist
  passes and a new version (`v2`, …) is frozen in the same dataset. Earlier versions and
  their models are unchanged.
- **Fix labels in the job.** Labels are only changed in the job, never on a dataset. From
  the dataset's page, **fix them in the job** opens the job's Review step; correct the
  frames there and publish again to make the next version. If the job was deleted, the
  dataset's page says so and there is no link.
- **Delete a job that has published data.** The confirmation keeps the job's datasets and
  models by default (a copy of the video is kept so they keep working); tick "Also delete
  its published datasets and models" to remove them too.
- **Find something that finished while you were away.** On **Home**, the **Runs** card has
  a **Running** tab (progress, elapsed time, where each run works, **Open**, and **Stop** for
  tracking, training and evaluation) and a **Recent** tab with the latest finished, failed and
  stopped runs. Each row has an **Open** link to the page that owns the work, failed runs included.

## The libraries

- **Datasets** (in the side panel): every dataset you have published, across all your jobs, with
  its newest version, the job it came from and how much has been made from it. A row opens
  the dataset's page.
- **Models** (in the side panel): every trained model, with the dataset version it was trained
  on and its score. A row opens the model's page.
