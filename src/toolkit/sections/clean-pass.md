## The clean pass

One short video of the whole feature, played the way a person uses the app. It runs from the starting route to the final result, and `/pr` publishes it on the pull request. Record it once a round on `t3-preview` or `playwright` is green, before you reply. Record nothing else: no exploring, and no round that ends `red` or `unverified`. The `http` and `static` tiers never record.

**Never drive the recording one tool call at a time.** The picture freezes for seconds between calls while you think. Write the whole pass as one script and play it in one call.

### Plan it

- **Cover the whole feature the criteria describe**, also the parts an earlier round proved, not only what this round re-checked. Use the steps and locators that worked. Leave out dead ends, console checks and repeats.
- **Get to the change at once.** Start on the route where the feature starts, go straight to it, and show only what the criteria are about. When the change is something to look at, with nothing to press, the pass is: load the page, scroll to it, hold.
- **Aim for 5 to 20 seconds, and never go over 30.**
- **Reset first, off camera.** Undo what your rounds left behind, or use new values. Sign in before the recording starts. The video is published, so it must show no password, token or other secret.

### Record it with `playwright-cli`

Use this on both browser tiers when you were handed a `playwright-cli` command. On `t3-preview`, open the session name you were given for it, and close that session afterwards. T3's own tab cannot play a script.

Save this in your scratch directory as `clean-pass.js`. Change the route, the output path and the steps in the middle. Keep the rest as it is, down to the last line: `run-code` refuses a script that ends in a semicolon. Keep 1280x720 too, because at 1280x800 the bottom of the picture was recorded as a grey strip. For a feature made for phones, use a phone size and check the frames.

```js
async (page) => {
  const pause = (ms) => page.waitForTimeout(ms);
  // Eased scrolls that bring the target to the middle of the screen, outermost scroller first.
  const scrollTo = (target) =>
    target.evaluate(async (el) => {
      const root = document.scrollingElement ?? document.documentElement;
      const overflow = (box) => getComputedStyle(box).overflowY;
      const boxes = [];
      for (let box = el.parentElement; box && box !== document.documentElement; box = box.parentElement) {
        // A body scrolls the whole page unless <html> sets an overflow of its own.
        const isPage = box === root || (box === document.body && overflow(document.documentElement) === 'visible');
        if (!isPage && box.scrollHeight > box.clientHeight && /auto|scroll/.test(overflow(box))) boxes.unshift(box);
      }
      boxes.unshift(root);
      for (const [i, box] of boxes.entries()) {
        const view = box === root ? { top: 0, height: innerHeight } : box.getBoundingClientRect();
        const aim = (boxes[i + 1] ?? el).getBoundingClientRect();
        const from = box.scrollTop;
        const room = box.scrollHeight - box.clientHeight - from;
        const by = Math.max(-from, Math.min(room, aim.top + aim.height / 2 - view.top - view.height / 2));
        if (Math.abs(by) < 1) continue;
        const ms = Math.min(1800, 500 + Math.abs(by) * 0.8);
        const start = performance.now();
        await new Promise((done) => {
          const step = (now) => {
            const t = Math.min(1, Math.max(0, (now - start) / ms));
            box.scrollTo({ top: from + by * (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2), behavior: 'instant' });
            if (t < 1) requestAnimationFrame(step);
            else done();
          };
          requestAnimationFrame(step);
        });
      }
    });
  const type = async (field, text) => {
    await field.click();
    await field.pressSequentially(text, { delay: 80 });
  };

  const size = { width: 1280, height: 720 };
  await page.setViewportSize(size);
  // Sign in here when the app needs it, before the recording starts.
  await page.goto('http://127.0.0.1:<port>/<starting route>');
  await page.screencast.start({ path: '<shotsDir>/clean-pass.webm', size, fps: 30 });
  const started = Date.now();
  try {
    await page.screencast.showActions({ cursor: 'pointer', duration: 500, style: { title: 'display: none' } });
    await pause(700);

    // The feature's own steps. These are examples.
    await scrollTo(page.getByLabel('Display name'));
    await type(page.getByLabel('Display name'), 'Ada Lovelace');
    await pause(300);
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByText('Saved as Ada Lovelace').waitFor();

    await pause(1500); // hold the final result, with no other pause just before it
  } finally {
    await page.screencast.stop();
  }
  return `clean pass: ${(Date.now() - started) / 1000} s`;
}
```

Play it with `playwright-cli -s=<session> run-code --filename clean-pass.js`, after an `open about:blank` when the session is not open yet. The pointer travels to each control and every action takes about half a second, so add a `pause` only where a reader needs time to see something change, and never over 1.5 seconds. Move down a page with `scrollTo`, never with `scrollIntoView`, a wheel tick or a key, because those jump. End on a `waitFor` that proves the final result, so a broken pass fails instead of saving.

### When there is no `playwright-cli`

- **`t3-preview`:** `preview_recording_start` and every step, **all sent together in one message**, so no thinking time lands between them. Send `preview_recording_stop` alone in the next message, because the gap before it is the final hold. Use several small `scroll` actions instead of one large one. Copy the file it returns to `<shotsDir>/clean-pass.<its extension>`.
- **The repo's own Playwright:** play the same script from a scratch file, with `recordVideo` on the context when `page.screencast` does not exist. Copy the video to `<shotsDir>/clean-pass.webm`.

### Check it

- The script printed a time under 30 seconds. Over that, cut steps the criteria do not need and play it again.
- The file exists, is not empty, and is under 10 MB, GitHub's limit for a video on a free plan.
- **Look at it.** When the device has `ffmpeg`, run `ffmpeg -i <video> -vf "fps=1,scale=320:-1,tile=5x6" -frames:v 1 -q:v 6 sheet.jpg` in your scratch directory and `Read` the sheet. Add `-sseof -1` before `-i` and use `scale=960:-1` alone for a last frame you can read. The whole page shows with no grey strip, the pointer moves, and the last frames show the final result.
- Its name is `clean-pass` and it is in the top level of `shotsDir`. `/pr` publishes only that file, from a run recorded as `green`. Replace the one an earlier green round left.
- Name it on the reply's `recording:` line. It gets no `saw:` line.

**A recording problem never changes the verdict.** When the recording fails or its tool is missing, delete the partial file and try once more. If that fails too, keep `green` and add `gap: No video of the clean pass was recorded: <reason>.` A `green` on a browser tier carries either a `recording:` line or that gap. The app itself going wrong during the pass is not a recording problem: judge it like anything else you saw.
