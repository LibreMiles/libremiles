# Icon library

**Implemented** as artwork. These files contain icons and launch assets only. Check final rendering with device masks, tinting, and notification settings before release.

```mermaid
flowchart TD
    Original["libremiles-selected.png"] --> Build["npm --prefix design run icons"]
    Cutout["libremiles-selected-cutout.png"] --> Build
    Build --> Dist["design/brand/dist"]
    Dist --> Preview["dist/index.html"]
    Dist --> Copy["Copy runtime files"]
    Copy --> Runtime["design/brand/icons"]
    Runtime --> Gallery["Design gallery and handbook favicon"]
    Runtime --> App["apps/mobile/assets"]
    classDef hold stroke-width:1.5px
    classDef ok stroke-width:1.5px
    classDef public stroke-width:1.5px
    class Original,Cutout,Dist hold
    class Build,Copy ok
    class Preview,Runtime,Gallery,App public
```

[`design/brand/kit/index.html`](../design/brand/kit/index.html) is the preview template copied into the ignored `design/brand/dist/` release. After `npm --prefix design run icons`, open `design/brand/dist/index.html`. Each tile links to an individual file. Runtime copies for the design gallery and handbook favicon live under [`design/brand/icons/`](../design/brand/icons/). The Expo app uses matching copies under [`apps/mobile/assets/`](../apps/mobile/assets/). The public website currently embeds its logo in each HTML page. See [Design references](design.md#artwork) for rebuild commands.

| Set | Contents |
| --- | --- |
| Brand | Original smooth wallet PNG, transparent adaptation, compact header, and single-color vector marks. Use the original for large square presentations, the transparent version over a page background, and the simple wallet-and-jet silhouette when color is limited. |
| Expo | PNG assets and an example app configuration fragment. The example assumes the assets are next to `app.json`. Merge only the fields you need and adapt the paths. Splash and notification images are separate assets for their respective plugins. |
| iOS | Xcode app icon set with default, dark, and tinted appearances, plus individual sizes. Use the entire `AppIcon.appiconset` directory for the asset catalog. |
| Android | Store image and the `res` directory for legacy, adaptive, and themed launchers and white notification glyphs. The launcher resource is `ic_launcher` and the notification drawable is `ic_notification`. |
| Web | Favicon, pinned-tab SVG, Apple touch icon, and regular and maskable web app assets. The sample manifest paths are relative to the web folder. |
| Desktop | ICO, ICNS, and a macOS iconset. |
| UI | 12 symbols in light and dark, with default and active states. Each SVG uses a 24-unit grid and each PNG is 72 pixels wide for 3x display. |
