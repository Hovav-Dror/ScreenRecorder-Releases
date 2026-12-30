# ScreenRecorder

Draw a rectangle on a webpage and copy it straight into a message. You can
also mark up a screenshot, capture a scrolling report or record a short video.
Everything is processed locally in Chrome or Brave. No account, uploads or
capture history.

[Install](#install) · [Update](#update) · [What changed](CHANGELOG.md)

![Select part of a webpage, highlight a task and save a PNG in 11 seconds.](docs/images/screenrecorder-demo.gif)

## Install

Use Chrome 116 or later, or a current version of Brave. PDF capture requires Chrome 125 or later or a current version of Brave.

1. Download [ScreenRecorder-0.3.5.zip](https://github.com/Hovav-Dror/ScreenRecorder-Releases/releases/download/v0.3.5/ScreenRecorder-0.3.5.zip) and extract it. Keep the folder where you want the extension to live. Alternatively, clone the repository with `git clone https://github.com/Hovav-Dror/ScreenRecorder-Releases.git`.
2. Open `chrome://extensions` or `brave://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder containing `manifest.json`.
4. Pin **ScreenRecorder** from the Extensions menu.

## Update

Save any open captures and recordings first.

- **ZIP installation** — Download [ScreenRecorder-0.3.5.zip](https://github.com/Hovav-Dror/ScreenRecorder-Releases/releases/download/v0.3.5/ScreenRecorder-0.3.5.zip) and extract it. Copy the contents of the extracted folder into the folder you originally loaded, replacing the old files. Keep `manifest.json` at the top level of that folder.
- **Git installation** — Run `git pull --ff-only` in your clone.

Open `chrome://extensions` or `brave://extensions`, click **Reload** on the ScreenRecorder card and check that it shows **0.3.5**.

## Take a screenshot

Open ScreenRecorder on the page you want to show.

<img src="docs/images/capture-menu.png" width="276" alt="The capture menu with three screenshot modes, file import and video recording.">

| Choose | What happens |
| --- | --- |
| **Selected area** | Drag a rectangle. Scroll vertically while dragging to extend it beyond the screen. **Copy** puts it on the clipboard. **Capture** opens the editor. |
| **Visible part** | The editor opens with the current view. |
| **Full page** | Capture a scrolling page, one panel, all panels or a PDF in a single image. |
| **Open image or PDF** | Open a file, drop it in the editor or paste an image. |

<details>
<summary>See how to select an area</summary>

![Drag the corners to adjust the area. The controls stay out of the screenshot.](docs/images/selected-area.png)

</details>

Draw an arrow or highlight a line. Choose **Redact** for private details.
Blurred text can still be readable. **Copy image** and **Save image** apply
the crop you've drawn. **Undo** brings the rest of the image back.

![A highlight and arrow point to the task in review.](docs/images/annotated-capture.png)

Copy or save before closing the editor. Check the download before closing if
your browser asks where to save it.

## Record a video

1. Choose **Record a video** and **Record this tab**. For a window or screen,
   choose **Browser sharing prompt**. Audio starts off.
2. Keep the recorder tab open. With **This tab**, the countdown appears on
   the page and disappears before recording.
3. Open the toolbar menu and click **Stop recording**. Check the preview and
   choose **Save video**, or [trim the clip](docs/USAGE.md#trim-a-recording-before-saving).

<details>
<summary>See setup, countdown and trim controls</summary>

![Choose a source and optional audio.](docs/images/video-recorder.png)
![The source tab counts down.](docs/images/recording-countdown.png)
![Start and End keep three seconds of the clip.](docs/images/recording-trim-preview.png)

</details>

See the [usage guide](docs/USAGE.md) for shortcuts, capture limits and permissions.
