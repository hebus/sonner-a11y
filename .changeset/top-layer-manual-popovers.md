---
"sonner-a11y": minor
---

feat: `topLayer` also keeps the toasts usable above a manual popover (`popover="manual"`), for pages that lock their background behind one. The toasts follow the last open modal dialog, or else the last open manual popover; `popover="auto"` ones are left alone.
