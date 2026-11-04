# ScreenRecorder

ScreenRecorder is a Chrome and Brave extension for screenshots and short
screen recordings. Capture a webpage, mark what you want people to notice, and
paste the result into a message or save it as an image. You can also record
and trim a short walkthrough of a tab, window, or screen.

Captures stay on your device. There's no account, upload, or capture history.

[Install](#install) · [Update](#update) · [Take a screenshot](#take-a-screenshot) ·
[Record a video](#record-a-video)

![11-second demo of selecting part of a webpage, highlighting a task in ScreenRecorder, and saving the result as a PNG.](docs/images/screenrecorder-demo.gif)

## Install

Use Chrome 116 or later, or a current version of Brave. You can load the
extension directly from its files.

1. Download [ScreenRecorder-0.3.1.zip](https://github.com/Hovav-Dror/ScreenRecorder-Releases/releases/download/v0.3.1/ScreenRecorder-0.3.1.zip)
   and extract it, or clone the repository with
   `git clone https://github.com/Hovav-Dror/ScreenRecorder-Releases.git`.
   Keep the folder where you want the extension to live.
2. In your browser's address bar, enter `chrome://extensions` for Chrome or
   `brave://extensions` for Brave.
3. Turn on **Developer mode** and select **Load unpacked**. Choose the folder
   that contains `manifest.json`.
4. Open the browser's **Extensions** menu and pin
   **ScreenRecorder — Screenshots & Video** to the toolbar.

## Update

Save any screenshots or recordings you want to keep before reloading.

- If you cloned the repository, run `git pull --ff-only` in the cloned folder.
- If you installed from a ZIP, extract the newer release and replace the files
  in the folder you originally loaded.

On your browser's extensions page, click **Reload** on the ScreenRecorder card.

## Take a screenshot

### Choose what to capture

Open a regular webpage and select **ScreenRecorder** in the toolbar.

| Choose | To capture |
| --- | --- |
| **Selected area** | A rectangle you draw on the page. |
| **Visible part** | The part of the page you can see right now. |
| **Full page** | The page from top to bottom, including content you have to scroll to see. |

**Visible part** and **Full page** open the image directly in the editor.

<img src="docs/images/capture-menu.png" width="356" alt="ScreenRecorder menu with three screenshot modes, Annotate an image, and Record a video.">

### Drag an area and choose Copy or Capture

In **Selected area** mode, drag a rectangle around what you want to keep. Drag a
corner to resize it. Choose **Copy** to put the image on your clipboard, or
**Capture** to open it in the editor.

The screenshot contains the area inside the rectangle. ScreenRecorder leaves
out the outline and buttons.

<details>
<summary>See an example of a selected area</summary>

![A rectangle surrounds the tasks on an example webpage. The selection toolbar shows Copy, Capture, and Cancel.](docs/images/selected-area.png)

</details>

### Mark up and save the image

Choose a tool such as **Arrow** or **Highlight**, then draw on the image. Use
**Select** to change a mark you've already added, or **Redact** to cover
sensitive details. Choose **Copy image** to paste the result elsewhere. To
download a file, choose **Save image**, enter a filename, pick PNG or JPEG,
and confirm with **Save image**.

![The image editor shows the captured checklist with a yellow highlight and an arrow pointing to In review.](docs/images/annotated-capture.png)

*This is the same selection in the editor. The highlight and arrow are included
when you copy or save the image.*

To start with an existing image, choose **Annotate an image** in the menu,
then open, paste, or drop an image into the editor. Save or copy your work
before closing the editor. The session is temporary.

## Record a video

### Pick a source and start

1. Open ScreenRecorder from the page you want to show and select
   **Record a video**.
2. For that page, keep **Source** set to **This tab** and select **Record this
   tab**. For a different tab, window, or screen, choose **Browser sharing
   prompt**, select **Choose source & record**, and pick what to share.
3. Approve the browser prompts when they appear. Keep the recorder tab open
   while you record.

<details>
<summary>See the recorder setup</summary>

<img src="docs/images/video-recorder.png" width="860" alt="Recorder setup showing This tab, Entire source, WebM, a three-second countdown, and optional audio controls.">

</details>

With **This tab**, the browser returns to the page and shows a three-second
countdown by default. Recording starts after the countdown clears. With
**Browser sharing prompt**, the countdown stays in the recorder tab.

![A countdown dial on the webpage reads Recording starts in 3 and offers Cancel recording.](docs/images/recording-countdown.png)

*The countdown stays out of the saved video.*

### Stop, preview, and save

Open the ScreenRecorder toolbar popup and select **Stop recording** to go straight
to the preview. You can also stop from the recorder tab or use the browser's
**Stop sharing** control. Play the preview, enter a filename, and choose **Save
video** to download the whole recording.

### Trim and save a clip

1. Under **Trim video**, move **Start** to cut the beginning, **End** to cut
   the ending, or both to keep a section in the middle. You can also scrub to
   a point in the video and choose **Set start to playhead** or **Set end to
   playhead**.
2. Choose **Play selection** to check the portion you’ll keep.
3. Enter a filename and choose **Save trimmed video**. Keep the recorder tab
   active during the export and wait for the download before closing it.

![Video preview with Start set to 00:01.00, End set to 00:04.00, and the Save trimmed video button.](docs/images/recording-trim-preview.png)

*This example keeps the three seconds between 0:01 and 0:04. To download the
whole recording instead, choose **Reset trim**, then **Save video**.*

Microphone and shared audio are off by default. Shared audio depends on the
source, browser, and operating system. The recorder saves WebM and offers MP4
when the browser can encode it. Clips are limited to 10 minutes, including
pauses, or around 256 MB.

## Troubleshooting and more options

- If **Copy** fails on an HTTP page, choose **Capture**, then **Copy image** in
  the editor.
- If capture fails on a browser settings page or other protected page, try a
  regular webpage. To capture a local HTML file, turn on **Allow access to
  file URLs** in the extension details.
- For keyboard controls, scrolling capture limits, recording part of a tab,
  and privacy and permission details, see the [usage guide](docs/USAGE.md).
