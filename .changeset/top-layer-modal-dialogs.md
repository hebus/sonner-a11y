---
"sonner-a11y": minor
---

feat: add a `topLayer` option that keeps the toasts usable above a modal `<dialog>`. The toasts and their live region follow the open modal dialog and go back to `<body>` when it closes, so they stay visible, clickable, focusable and announced. Off by default.
