# ScreenRecorder usage guide

[Install ScreenRecorder and take a first screenshot](../README.md).

## Select an area

To capture more than one screen, start dragging a box and keep the mouse
button down. Scroll up or down with the wheel, trackpad, or Page Up and
Page Down. Release at the far edge, then choose **Copy** or **Capture**.
You can also drag a corner and scroll to extend an existing box.

After you release, scrolling lets you review the box without changing its
size. Keep the tab active while ScreenRecorder stitches the image. It returns
to where you were when you chose Copy or Capture. On a fixed dashboard, you can
scroll a list before drawing. If you start dragging in the header or margin,
move into the list and scroll. The box snaps to the list and excludes the
fixed controls. The panel must fit on screen. To capture the entire panel, use **Full page**.

### Keyboard controls

Choose **Selected area**. Drag a box or press Enter on **Select entire viewport**.
Move it with the arrow keys, resize with Alt + arrows, and hold Shift for a
larger step. With the box focused, use ⌘/Ctrl + C to copy or Enter to edit.
Tab reaches **Copy**, **Capture** and **Cancel**. Escape cancels.

Quick copy requires a secure page such as HTTPS or localhost. If it fails,
choose **Capture**, then **Copy image** in the editor. On protected browser
pages, **Selected area** opens the visible image with **Crop** selected.

## Capture a scrolling page

**Full page** starts automatically for one scroll area. For several areas,
click a panel or choose it in **Scroll area**, then click **Capture**. **Full
page (all panels)** expands all detected panels. Side-by-side panels keep
their columns. Nested or overlapping panels appear in separate sections.

**Keep header and sidebar** controls the surrounding page for one panel.
Change the default in the toolbar menu or override it in the panel chooser.
Cancel with Escape to restore your place.

- Limits are 30,000 pixels per side, 64 megapixels and 60 tiles. If the page
  exceeds a limit, capture one panel or a smaller area.
- Check both ends of long lists. Rows loaded only while scrolling, changing
  content and frames from other sites may be incomplete. Fixed elements can
  appear in the first tile. Keep the tab active and its size and zoom unchanged.
- For a PDF in its own tab, **Full page** stacks up to 60 pages in one image.
  If it fails, save the PDF and choose **Open image or PDF**.
- On browser settings pages, use **Visible part**. For local HTML, enable
  **Allow access to file URLs** in the extension details.

## Work in the editor

- Open or drop a PNG, JPEG, WebP, GIF (first frame) or PDF up to 32 MiB.
  Paste an image with ⌘/Ctrl + V. A second import opens a new editor tab.
- **Crop** previews the area. **Apply crop**, **Copy image** or **Save image**
  keeps it. Cancel the crop to keep the full image. **Resize** changes the
  file dimensions. Zoom only changes your view. Use **Hand** or Space to pan.
- Use **Select** or the annotation list to edit a mark. Double-click text to
  edit it. Shift constrains shapes and lines. Press **?** for shortcuts.
- Cover private text with **Redact**, leaving a margin around it. Inspect the
  exported image before sharing. **Blur** softens detail and can leave words
  readable. You can undo a mask or crop while the editor remains open.

## Record part of a tab

Choose **This tab** or pick a browser tab through **Browser sharing prompt**.
Select the rectangle option, drag on the live preview and choose **Use rectangle
& start**. The same arrow keys work after **Select whole preview**. Escape
cancels. The box stays in place as the page scrolls. A change in video dimensions
stops capture. Shared audio covers the whole tab.

## Set recording options

The default is WebM at up to 720p and 10 fps with a three-second countdown.
For smoother motion or fine text, choose 1080p at 30 fps. Check the end of
the clip on a busy computer. MP4 appears when the browser can encode it.
The browser sharing prompt puts the countdown in the recorder tab.

Microphone, shared audio and countdown sounds start off. Audio availability
depends on the browser, source and OS. **Pause** keeps inputs connected.
**Stop recording** releases them and opens the preview. **Discard** clears it.
Save before sleep or the session limit of 10 minutes including pauses, or
roughly 256 MB.

## Trim a recording before saving

Move **Start** and **End** or set them at the playhead. Choose **Play selection**,
then **Save trimmed video**. Keep this tab active. Export can take as long as
the selected clip. **Reset trim** returns to the original.

## Local data and permissions

Closing or reloading an editor or recorder loses unsaved work. The extension
keeps the header preference locally and has no capture history. Clipboard and
downloaded copies remain under your control. Capturing an open PDF can request
the document again from its original site. No capture is uploaded.

| Permission | Purpose |
| --- | --- |
| `activeTab` | Temporary access to the tab where you opened the extension. |
| `scripting` | Selection, scrolling and the source countdown. |
| `offscreen` | Process screenshots in a hidden local document. |
| `clipboardWrite` | Copy the chosen image. |
| `clipboardRead` (optional) | Read an image for **Paste image**. Keyboard paste works without it. |
| `tabCapture` (optional) | Record **This tab** when requested. |
