# Design

## World

A restrained workbench for daily memory review. A compact header holds project scope and account controls, with familiar destinations beneath it. Search, filters and memory records lead the content. Local diagnostics disclose in a native collapsible section rather than occupying the first screen. Statistics are compact inline facts.

## Type

Self-hosted Wix Madefor Text for headings and interface, with PingFang SC and Microsoft YaHei for Chinese. The font and its OFL license ship with the app. Fixed type sizes, zero letter spacing, and tabular numerals for counts. Monospace is limited to code and identifiers.

## Theme

The existing light/dark control and saved preference stay. Light uses white content and cool neutral secondary surfaces; dark uses neutral graphite with lighter raised surfaces. Lists, controls, popovers, dialogs and drawers all use the active theme. Blue identifies primary actions and current selections; green, amber and red convey success, waiting and failure. Hover changes the surface without changing the text hierarchy. Selected options retain a checkmark and tinted background, while keyboard focus uses an immediate contrasting outline.

## Layout and States

Content is capped at 1440px. Cards and controls have 8px and 6px corners. On phones the project picker occupies its own row, navigation opens from the menu, filters share a row, and memory status moves below the summary. Dialog headers and actions stay inside the same themed surface; drawer content scrolls between them. Disabled controls have distinct fill, text and cursor states.
