# User guide

How to go from signing in to a trained model. Each job moves through four steps, shown in the
step strip at the top of the job: **Annotate**, **Track**, **Review**, **Publish**. A job ends
at Publish: what you do with the published data afterwards (train a model, export it) happens
on the Datasets and Models pages. Locked steps light up as you finish the ones before them.
The draft (your boxes and corrections) can be edited at any time; the versions you publish are
frozen.

## Sign in and create a job

- Open the app. If sign-in is enabled, choose Google, Microsoft, Facebook or email on the
  sign-in page. When you are signed in, the account menu in the top bar has **Sign out**.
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

The **Datasets** page in the sidebar lists every dataset you have published, across all your
jobs: the name, the newest version, the job it came from, the frames, the classes and what
has been made from it. A row opens the dataset's page.

### A dataset

The dataset page shows the dataset and its versions.

- **Versions** (left): pick a version. The list says when each was published.
- **What is in <version>**: the frames, the classes, the train/validation split and the
  class balance of the selected version. Each class shows the colour it has in the job, here and in the Datasets list.
- **Made from <dataset>**: everything made from any of its versions — models and exports,
  each with its settings, its state and its version. A finished training run opens its model
  page; a finished export offers **Download**. **Run again** opens the option with the
  settings an earlier output used.
- **Where it came from**: the job the dataset was made in. To change labels, **fix them in
  the job** (it opens the job's Review step) and publish again: that makes the next version.
  Labels are only ever changed in the job, never on the dataset. If the job was deleted, it
  says so instead — the dataset and its models are kept.
- **Rename** changes the dataset's name and nothing else.
- Under the contents, the **options** for the selected version are cards in two groups, and
  they change when you pick another version.

### What you can do with a version

One card per thing you can do. Four work today, two are previews marked
**Coming soon** that cannot start anything:

- **Train a model** — fine-tune a YOLO model on this version.
- **Export** — the version as a zip: YOLO, COCO JSON, Pascal VOC or mask PNGs.
- **Evaluate a model** — score a trained model on this version and see where it is wrong.
- **Compare runs** — two to five finished training runs of the version side by side.
- **Run a custom script** and **Reinforcement learning** — coming soon. Their pages
  preview what the option will do and what it will need, with Start switched off.

#### Train a model

- Open **Train a model** for a version.
- In **Training setup** you can see the base model and click **Change** to pick another.
  **Edit settings** opens the epochs, batch size and image size fields; **Done** closes them.
- Click **Start training**. The **Progress** panel shows the epoch, a progress bar, and a
  chart of box loss (lower is better) and mAP50-95 (higher is better). **Stop training**
  cancels a run.
- When a run completes, the **Result** panel says "Training complete." and **Download model**
  gives you the weights. The model then has its own page, and past runs are listed under the
  dataset.

#### Export a version

- Open **Export** for a version.
- Pick a format — **YOLO** (labels and data.yaml), **COCO JSON** (one JSON file), **Pascal
  VOC** (XML per image) or **Mask PNGs** (one PNG per frame) — and optionally tick **Include
  the frames** to cut the frames out of the video into images.
- Click **Export**. When it is done, **Download** gives you the zip.

#### Compare runs

- Open **Compare runs** for a version. The page lists the version's finished training runs,
  oldest first, with a tick box each.
- Tick two to five of them and press **Compare**. Once you have ticked one, the runs of
  another task cannot be ticked, and after five the rest are full; the row says why.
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
- The address holds the choice, so a comparison can be reloaded and bookmarked. **Change
  runs** goes back to the list with the same runs ticked.
- A finished run's page links to it: **Compare with other runs** opens the comparison with
  that run ticked, when the version has another finished run of the same task.

### The model page

The **Models** page in the sidebar lists every trained model with what it was trained on and
its score; a row opens the model's page. The page shows:

- **Trained on**: the dataset and version it was trained on (a link to them), and the
  settings it used (epochs, batch, image size).
- **Scores**: the final score and the per-epoch chart, with **Download weights** for a
  finished run.
- **Use this model**: the things you will be able to do with it (Evaluate on another
  dataset, Test on a video, Auto-label new videos) — all coming soon.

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
- **Find something that finished while you were away.** The **Activity** button in the top bar
  is always there. A dot means something ended since you last looked; the panel shows
  **Running** (with progress and a Stop button for tracking and training), **While you were
  away** (what ended after you last opened it) and **Earlier** (the rest of this week). Each
  entry has an **Open** link to the page that owns the work.

## The libraries

- **Datasets** (in the sidebar): every dataset you have published, across all your jobs, with
  its newest version, the job it came from and how much has been made from it. A row opens
  the dataset's page.
- **Models** (in the sidebar): every trained model, with the dataset version it was trained
  on and its score. A row opens the model's page.

## Settings

**Settings** (at the foot of the side panel) is one page with its own list on the left. It holds **General**, **Notifications** and **Labels**;
other sections join the list as they are added, and a heading with nothing under it is not shown. Every change is saved
as you make it: **Saved** appears beside the title, and if the change could not be saved, **Not saved** does, and the
old value comes back.

- **Theme**: match your device, or choose light or dark.
- **Side panel**: open or collapsed. It follows you between browsers. Annotate and Review always start collapsed,
  so the video gets the room.
- **Where to run first**: the last place you used, Cloud GPU or Linked Resources. It only fills in the choice on Track
  and Train; you can change it each time, and a place that cannot run the work is handled as before.
- **Training preset**: the preset the Train page starts with. The names come from the training contract.
- **Keep the Output closed**: inside a job or run the Output stays one line until you open it.

### Notifications

A table of what to be told about, with a box for **In OccipLab** (the bell) and one for **Browser**: Tracking (finished or failed,
and frames to review), Training, Evaluate and try, and Uploads and exports (which include publishing a dataset). Every box is on until you
turn it off, and each change is saved as you make it. A box with a dash means the kinds of that row disagree; one click turns them all on.
**A failure always comes through**, whatever is off here. Email, Linked Resources and billing notices are not in the table yet.

**Browser notifications** shows a notification when a run ends while the tab is hidden, for the kinds whose Browser box is on. Your browser
asks for permission once, and the permission stays in that browser, so the switch is kept per browser, not with your account. If the browser
refuses, the switch goes back off and says so; allow notifications for the site in the browser's settings to try again.

### Labels

The colours new labels take, in order. Click a colour to change it (it is saved when you settle on one), **Add a colour** adds the next
standard colour (up to 32), the cross removes one (at least 1 stays), and **Reset** goes back to the ten standard colours after a question.
Labels you already made keep the colours they have. **On a frame** shows the first colours on sample boxes.

Search (Ctrl K) finds each section of Settings by name. Linked Resources has its own place in the side panel.
