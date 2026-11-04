# ScreenRecorder usage guide

See the [README](../README.md) to install the extension and try your first
capture.

## Select an area with the keyboard

In **Selected area** mode, focus **Select entire viewport** and press Enter to
create a selection. Use the arrow keys to move it and Alt + arrow keys to resize
it. Hold Shift for a larger step. Press Tab to reach **Copy**, **Capture**, or
**Cancel**. Press Escape to dismiss the selection.

Quick **Copy** uses the webpage's clipboard and requires a secure context, such
as HTTPS or localhost. If copying fails, the selection stays open. You can retry
or select **Capture** and use **Copy image** in the editor.

## Capture a scrolling page

**Full page** measures the document when capture starts. It can capture up to
30,000 pixels per side, 64 megapixels, or 60 tiles. Use **Visible part** or
**Selected area** if the page is too large.

The extension scrolls the main document. It might miss content in nested
scrolling panels, cross-origin frames, lists that only render visible items,
or sections that load or change while the page scrolls. Fixed and sticky
elements appear in the first tile. Use **Cancel** or Escape to stop the capture;
the extension restores the original scroll position and page styles.

## Work in the editor

- **Open image**, **Paste image**, drag and drop, and Command/Ctrl + V can import
  PNG, JPEG, WebP, or GIF images. GIF imports the first frame. Use a file of
  32 MiB or less within the screenshot pixel limits. Importing another image
  into an active editor opens a separate tab.
- **Crop** previews the crop until you choose **Apply crop**. **Resize**
  changes the exported dimensions, while zoom changes your view. Cropping and
  resizing preserve editable annotations, and you can undo both.
- Add arrows, lines, shapes, text, pen marks, and brush or area highlights.
  Hold Shift for square rectangles, circular ellipses, or snapped arrows and
  lines. Choose **Select** or use **Select annotation** to edit existing marks.
  Double-click text with **Select**, or choose **Edit text** in the properties
  panel.
- Use **Hand** or hold Space to pan. Use **1:1** for actual size or **Fit** to see
  the whole image. Open **Keyboard shortcuts** for more controls.
- Use **Redact** for an opaque cover in the exported image. **Blur** is for
  softening details that don't need redaction.

## Record part of a tab

1. In the recorder, set **Record** to **Rectangle in a tab**.
2. For **This tab**, choose **Select rectangle in this tab**. For **Browser
   sharing prompt**, choose **Choose tab & select rectangle**, then select a
   browser tab in the chooser.
3. Drag over the area in the live preview, then choose **Use rectangle &
   start**. To select with the keyboard, use **Select whole preview**, the
   arrow keys to move, and Alt + arrow keys to resize. Hold Shift for a larger
   step. Choose **Cancel** or press Escape to release the source before
   recording.

The rectangle stays fixed in the viewport as you scroll. Keep the source size
and zoom unchanged. If the captured video dimensions change, the recorder stops
and keeps the clip so far. Enabled tab audio includes audio from the whole tab.

## Set recording options

- **Countdown** defaults to three seconds. Choose five or ten seconds for more
  time, or choose **Off · start at once**. With **This tab**, the countdown
  appears on the captured tab and clears before the recording starts. With
  **Browser sharing prompt**, it appears in the recorder. **Countdown beeps**
  enables sound cues; shared system audio can pick them up.
- **Quality** defaults to up to 1080p at 30 frames per second. Choose
  **720p · Smaller file** to reduce file size. Resolution and frame rate depend
  on the source and browser.
- **Microphone** may trigger a permission prompt. If access is denied, the
  recorder releases the capture so you can retry. The browser or operating
  system may also require screen recording permission. The recorder tells you
  if you requested shared audio and the browser didn't provide it.
- **Pause** stops adding frames, but screen and microphone sharing stay connected
  until you stop or discard. Select **Stop recording** in the ScreenRecorder
  toolbar popup or recorder tab to release the sources and open a temporary
  preview. **Discard** releases the temporary clip.

The 10-minute and approximate 256 MB limits depend on browser timers and
delivery of encoded video data. Stop and save before putting the computer to
sleep.

## Trim a recording before saving

1. Choose **Stop recording** to open the preview.
2. Under **Trim video**, move **Start** to cut the beginning, **End** to cut the
   ending, or both to keep a section in the middle. You can also seek in the
   preview and choose **Set start to playhead** or **Set end to playhead**.
3. Choose **Play selection** to check the clip, then **Save trimmed video**.
   Keep the recorder tab active while it saves. This can take about as long as
   the selected clip.

The saved clip keeps the recording format and any recorded audio. The original
stays in the preview. Choose **Reset trim** to save the whole recording.

## Local data and permissions

The extension bundles all its assets and works offline. There is no server,
account, analytics, upload, or capture history. Unsaved images, annotations,
and recordings stay in memory for the current session. Closing or reloading an
editor or recorder, reloading the extension, or restarting the browser clears
unsaved work.

| Permission | Why the extension uses it |
| --- | --- |
| `activeTab` | Get temporary access to the tab where you invoke the extension. |
| `scripting` | Add the screenshot controls and the recording countdown to that tab. |
| `offscreen` | Process screenshot images in a hidden local document. |
| `clipboardWrite` | Copy an image when you request it. |
| `clipboardRead` (optional) | Read an image when you choose **Paste image**. Keyboard paste works without this permission. |
| `tabCapture` (optional) | Record the tab where you opened the extension. Requested when you start **This tab** recording. |
