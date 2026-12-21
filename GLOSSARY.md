# Bruno

Bruno is an API client for building, sending, and inspecting requests in collections. This glossary records project-specific language so concepts stay unambiguous in discussion, code, and docs.

## Language

**Request Snapshot**:
A shareable PNG of the in-window region the user selects after sending a request—typically the URL bar plus request and response panes. The desktop app captures that rectangle via `webContents.capturePage`, then copies the image to the clipboard and saves it under Downloads.
_Avoid_: html-to-image card rendering, desktop screen capture (`desktopCapturer`), or full-window screenshots with no selection step.
