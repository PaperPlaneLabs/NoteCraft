# Change colour

Select **Change colour** in the toolbar (keyboard: **C**), choose the replacement
colour, and sweep over existing notes with the pen or mouse. Choose Pen only,
Highlighter only, Brush only, Shapes only, Text only, or All ink, shapes & text.
The width controls the circular sweep area. The same controls are in tool settings.

Contact recolours the entire matching stroke, shape, or typed text item. Handwriting
belongs to its original Pen/Brush category, including glitter tips. Highlighter
opacity, pressure, native vector geometry, and other stroke settings are preserved.
Imported page images/PDF backgrounds and inserted objects are not recoloured.

One completed sweep is one undo step. Cancellation discards the preview, misses
and already matching colours produce no edit, and fast sweeps interpolate between
input samples. Recolouring uses the existing page model, renderer, and persistence
path; there is no idle animation or extra canvas. Coalesced input is processed as a
batch with one preview render when it changes content.
